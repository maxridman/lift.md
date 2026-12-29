import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  ACT_ELEVATOR_KINDS,
  ACT_STOP_REASONS,
  type ActEditInput,
  approveActEdits,
  approveStatements,
  assertDirectEdit,
  checkActs,
  countActEdits,
  createCorrection,
  discardDrafts,
  generatePeriod,
  getCloseBlockers,
  getStatement,
  isLockedFrom,
  listActs,
  listSentActEdits,
  previewSentActEdits,
  recallActEdits,
  returnActEdits,
  saveActEdits,
  saveManyActEdits,
  saveCompanyProfile,
  sendActEdits,
} from "../../src/modules/billing";
import { roleDefaults } from "../../src/modules/identity/catalog";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  EQUIPMENT_KINDS,
  getContract,
  setMonthlyFee,
  terminateContract,
} from "../../src/modules/register";
import { IDLE_REASONS } from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

type EditDraft = ActEditInput extends infer E ? (E extends unknown ? Omit<E, "id"> : never) : never;

/** ADR-114: accounting edits draft acts, the Head of Servicing approves, then the base changes. */
describeWithDb("edits of acts with approval", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let accountant: UserActor;
  let head: UserActor;
  const now = () => new Date("2026-12-29T09:00:00Z");
  const clock = { now };
  const deps = { periodLock: { isLockedFrom }, now };
  const MONTH = "2026-12";

  const user = async (role: "global_admin" | "accounting" | "servicing"): Promise<UserActor> => ({
    kind: "user",
    userId: await createUser(db, { role }),
    role,
    permissions: new Set<PermissionCode>(
      role === "global_admin" ? PERMISSION_CODES : roleDefaults(role),
    ),
    requestId: newId(),
  });

  async function newClient() {
    const { id: clientId } = await createClient(db, admin, {
      legalName: `Client ${newId().slice(-8)}`,
      legalAddress: "str. Test 5, Chișinău",
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "commercial",
      addressLine: "str. Test 5",
    });
    return { clientId, buildingId };
  }

  /** A commercial contract since January with its December act; monthly fees in bani. */
  async function actWith(fees: number[], place?: { clientId: string; buildingId: string }) {
    const { clientId, buildingId } = place ?? (await newClient());
    const number = `C-${newId().slice(-10)}`;
    const { id: contractId } = await createContract(
      db,
      admin,
      {
        clientId,
        number,
        signedOn: "2025-12-20",
        validFrom: "2026-01-01",
        idleFeePolicy: "pro_rata_calendar_days",
      },
      deps,
    );
    const units: string[] = [];
    const elevators: string[] = [];
    for (const monthlyFeeBani of fees) {
      const { id: elevatorId } = await createElevator(db, admin, { buildingId });
      const coverage = { contractId, elevatorId, coverageFrom: "2026-01-01" };
      const { id } = await attachElevatorToContract(db, admin, coverage, deps);
      const fee = { contractUnitId: id, fromMonth: "2026-01", monthlyFeeBani };
      await setMonthlyFee(db, admin, fee, deps);
      units.push(id);
      elevators.push(elevatorId);
    }
    await generatePeriod(db, admin, { month: MONTH, contractIds: [contractId] }, clock);
    const { rows } = await db.execute<{ id: string }>(
      sql`SELECT id FROM billing.statement WHERE contract_id = ${contractId}`,
    );
    return { clientId, buildingId, contractId, number, units, elevators, statementId: rows[0]!.id };
  }

  const withId = (edit: EditDraft) => ({ id: newId(), ...edit }) as ActEditInput;
  const save = async (statementId: string, edits: EditDraft[], version = 0) => {
    const setId = version === 0 ? null : await openSetId(statementId);
    const input = { statementId, setId, version, edits: edits.map(withId) };
    return (await saveActEdits(db, accountant, input, clock)).set;
  };
  const setsOf = async (...statementIds: string[]) =>
    (await listActs(db, accountant, { month: MONTH }))
      .filter((a) => statementIds.includes(a.statementId))
      .map((a) => ({ setId: a.set!.id, version: a.set!.version }));
  const openSetId = async (statementId: string) => (await setsOf(statementId))[0]!.setId;
  const send = async (statementId: string) =>
    sendActEdits(db, accountant, { month: MONTH, sets: await setsOf(statementId) }, clock);
  const sentOf = async (statementId: string) => {
    const { items } = await listSentActEdits(db, head);
    return items.find((i) => i.statementId === statementId)!.set!;
  };
  const approve = async (
    statementId: string,
    more: { accept?: string[]; note?: string; expectedTotalBani?: string } = {},
    by = head,
  ) => {
    const set = await sentOf(statementId);
    const item = { setId: set.id, version: set.version, expectedTotalBani: set.totalBani, ...more };
    return approveActEdits(db, by, { items: [item] }, clock);
  };
  /** Saves, sends and approves in one go. */
  const applied = async (statementId: string, edits: EditDraft[]) => {
    const set = await save(statementId, edits);
    await send(statementId);
    expect((await approve(statementId)).refused).toEqual([]);
    return set!;
  };
  const read = (id: string) => getStatement(db, admin, { statementId: id });
  const actOf = async (statementId: string) =>
    (await listActs(db, accountant, { month: MONTH })).find((a) => a.statementId === statementId)!;
  const bySql = async <T extends Record<string, unknown>>(query: ReturnType<typeof sql>) =>
    (await db.execute<T>(query)).rows;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    admin = await user("global_admin");
    accountant = await user("accounting");
    head = await user("servicing");
    await saveCompanyProfile(
      db,
      admin,
      {
        legalName: "SRL „Test Lift”",
        idno: "1003600000001",
        vatCode: "0300001",
        officeAddress: "mun. Chișinău, str. Test 1",
        legalAddress: "mun. Chișinău, str. Test 2",
        phone: "022 00-00-00",
        email: "office@example.test",
        website: "example.test",
        signerName: "Test S.",
      },
      deps,
    );
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("keeps the forms' lists equal to servicing's and the register's", () => {
    expect(ACT_STOP_REASONS).toEqual(IDLE_REASONS);
    expect(ACT_ELEVATOR_KINDS).toEqual(EQUIPMENT_KINDS);
  });

  it("changes nothing until the Head of Servicing approves, then changes the base and the act", async () => {
    const a = await actWith([100_000, 50_000]);
    const number = `${a.number}/2`;
    const set = await save(a.statementId, [
      { kind: "fee", contractUnitId: a.units[0]!, scope: "onward", amountBani: "80000" },
      { kind: "number", number },
      { kind: "building_type", buildingId: a.buildingId, type: "residential" },
    ]);
    // 800 + 500 lei, no VAT once residential; the act itself is untouched.
    expect(set).toMatchObject({ status: "draft", version: 1, totalBani: "130000" });
    expect(set!.beforeTotalBani).toBe("180000");
    expect((await read(a.statementId)).current.totalBani).toBe(180_000n);
    const before = await getContract(db, admin, a.contractId);
    expect(before.number).toBe(a.number);

    await send(a.statementId);
    expect((await listSentActEdits(db, head)).items.at(-1)).toMatchObject({
      statementId: a.statementId,
      month: MONTH,
      sentBy: accountant.userId,
    });
    expect(await approve(a.statementId)).toMatchObject({ refused: [] });

    const after = await read(a.statementId);
    expect(after.current).toMatchObject({ netBani: 130_000n, totalBani: 130_000n });
    expect(after.needsRegeneration).toBe(false);
    expect((await getContract(db, admin, a.contractId)).number).toBe(number);
    // The next month bills the new fee too.
    await generatePeriod(db, admin, { month: "2027-01", contractIds: [a.contractId] }, clock);
    const next = await bySql<{ net: string }>(sql`
      SELECT v.net_bani::text AS net FROM billing.statement_version v
        JOIN billing.statement s ON s.id = v.statement_id
       WHERE s.contract_id = ${a.contractId} AND s.period_month = '2027-01-01'`);
    expect(next[0]!.net).toBe("130000");
    // The approval names both people and what changed.
    const [audit] = await bySql<{ actor_id: string; after: { proposedBy: string } }>(sql`
      SELECT actor_id, after FROM audit.audit_log
       WHERE action = 'billing.act_edit.approve' AND entity_id = ${a.statementId}`);
    expect(audit).toMatchObject({
      actor_id: head.userId,
      after: { proposedBy: accountant.userId },
    });
  });

  it("adds elevators of a building that isn't in the register yet, making it once", async () => {
    const a = await actWith([100_000]);
    const add = (addressLine: string, type: "commercial" | "residential"): EditDraft => ({
      kind: "unit_add",
      elevatorId: null,
      newElevator: {
        buildingId: null,
        newBuilding: { type, addressLine, locality: "Chișinău" },
        kind: "passenger_elevator",
        registrationNo: null,
      },
      coverageFrom: "2026-12-01",
      feeBani: "30000",
    });
    const buildings = () =>
      bySql<{ address_line: string; type: string }>(
        sql`SELECT address_line, type FROM register.building
             WHERE client_id = ${a.clientId} AND id <> ${a.buildingId}`,
      );
    await save(a.statementId, [
      add("str. Nouă 7", "commercial"),
      add("Str Noua,  7 ", "commercial"),
    ]);
    expect(await buildings()).toEqual([]);
    await send(a.statementId);
    expect((await approve(a.statementId)).refused).toEqual([]);
    expect(await buildings()).toEqual([{ address_line: "str. Nouă 7", type: "commercial" }]);
    // Another address: both stand on an act of its own (ADR-115), this one keeps its elevator.
    expect((await actOf(a.statementId)).act!.units).toHaveLength(1);
    const acts = (await listActs(db, accountant, { month: MONTH })).filter(
      (x) => x.contractId === a.contractId,
    );
    expect(acts.map((x) => x.act!.netBani).sort()).toEqual(["100000", "60000"]);
    // The same address with another type would change the VAT unseen.
    await expect(save(a.statementId, [add("str. Nouă 7", "residential")])).rejects.toMatchObject({
      code: "act_edit_building_exists",
    });
    const both = { ...add("str. A 1", "commercial") } as Extract<EditDraft, { kind: "unit_add" }>;
    both.newElevator!.buildingId = a.buildingId;
    await expect(save(a.statementId, [both])).rejects.toThrow(/required/);
  });

  it("changes one month only when asked", async () => {
    const a = await actWith([100_000]);
    await applied(a.statementId, [
      { kind: "fee", contractUnitId: a.units[0]!, scope: "month", amountBani: "70000" },
    ]);
    expect((await read(a.statementId)).current.netBani).toBe(70_000n);
    const { act } = await actOf(a.statementId);
    expect(act!.units[0]).toMatchObject({ feeBani: "100000", overrideBani: "70000" });
  });

  it("takes stopped days off with both days included, and puts them back", async () => {
    const a = await actWith([310_000]);
    // Five days, the 12th to the 16th; a power cut too leaves the fee here.
    await applied(a.statementId, [
      {
        kind: "stop_add",
        elevatorId: a.elevators[0]!,
        from: "2026-12-12",
        lastDay: "2026-12-16",
        reason: "power_outage",
      },
    ]);
    expect((await read(a.statementId)).current.netBani).toBe(260_000n);
    const [stop] = await bySql<Record<string, unknown>>(sql`
      SELECT status, affects_fee, reported_by, confirmed_by, period::text AS period
        FROM servicing.idle_period WHERE elevator_id = ${a.elevators[0]!}`);
    expect(stop).toEqual({
      status: "confirmed",
      affects_fee: true,
      reported_by: accountant.userId,
      confirmed_by: head.userId,
      period: "[2026-12-12,2026-12-17)",
    });
    const { act } = await actOf(a.statementId);
    await applied(a.statementId, [{ kind: "stop_remove", idlePeriodId: act!.stops[0]!.id }]);
    expect((await read(a.statementId)).current.netBani).toBe(310_000n);
  });

  it("adds a new elevator without spending an ID on the preview, and removes one", async () => {
    const a = await actWith([100_000, 50_000]);
    const counter = async () =>
      (
        await bySql<{ v: string }>(sql`SELECT last_value::text AS v FROM register.elevator_no_seq`)
      )[0]!.v;
    const ids = await counter();
    await save(a.statementId, [
      {
        kind: "unit_add",
        elevatorId: null,
        newElevator: {
          buildingId: a.buildingId,
          newBuilding: null,
          kind: "passenger_elevator",
          registrationNo: "77",
        },
        coverageFrom: "2026-12-01",
        feeBani: "30000",
      },
      { kind: "unit_remove", contractUnitId: a.units[1]!, lastDay: "2026-11-30" },
    ]);
    expect(await counter()).toBe(ids);
    await send(a.statementId);
    const { set } = await actOf(a.statementId);
    expect(set!.netBani).toBe("130000");
    expect((await approve(a.statementId)).refused).toEqual([]);
    expect(await counter()).not.toBe(ids);
    const after = await actOf(a.statementId);
    expect(after.act!.units.map((u) => u.feeBani).sort()).toEqual(["100000", "30000"]);
    expect(after.set).toBeNull();
  });

  it("moves an elevator from another contract and corrects that act too", async () => {
    const from = await actWith([100_000, 40_000]);
    const to = await actWith([10_000], from);
    const set = await applied(to.statementId, [
      {
        kind: "unit_add",
        elevatorId: from.elevators[1]!,
        newElevator: null,
        coverageFrom: "2026-12-01",
        feeBani: "45000",
      },
    ]);
    expect(set.edits[0]!.old).toMatchObject({ contractNumber: from.number });
    expect((await read(to.statementId)).current.netBani).toBe(55_000n);
    expect((await read(from.statementId)).current.netBani).toBe(100_000n);
  });

  it("applies the accepted edits and returns the others with a reason", async () => {
    const a = await actWith([100_000, 50_000]);
    await save(a.statementId, [
      { kind: "fee", contractUnitId: a.units[0]!, scope: "onward", amountBani: "90000" },
      { kind: "fee", contractUnitId: a.units[1]!, scope: "onward", amountBani: "10000" },
    ]);
    await send(a.statementId);
    const set = await sentOf(a.statementId);
    const accept = [set.edits[0]!.edit.id];
    const preview = await previewSentActEdits(db, head, { setId: set.id, accept }, clock);
    expect(preview.netBani).toBe("140000");
    const partly = { accept, expectedTotalBani: preview.totalBani };
    // Without a reason nothing goes back.
    expect((await approve(a.statementId, partly)).refused).toMatchObject([{ code: "validation" }]);
    expect(await approve(a.statementId, { ...partly, note: "price is wrong" })).toMatchObject({
      refused: [],
    });
    const after = await actOf(a.statementId);
    expect(after.act!.netBani).toBe("140000");
    expect(after.set).toMatchObject({ status: "returned", decisionNote: "price is wrong" });
    expect(after.set!.edits).toHaveLength(1);
    // The returned edit is taken up again as a new set.
    const again = await save(a.statementId, [
      { kind: "fee", contractUnitId: a.units[1]!, scope: "onward", amountBani: "40000" },
    ]);
    expect(again).toMatchObject({ status: "draft", version: 1 });
  });

  it("applies nothing when the act moved since the approver looked", async () => {
    const a = await actWith([100_000, 50_000]);
    await save(a.statementId, [
      { kind: "fee", contractUnitId: a.units[0]!, scope: "onward", amountBani: "90000" },
    ]);
    await send(a.statementId);
    const other = { contractUnitId: a.units[1]!, fromMonth: MONTH, monthlyFeeBani: 60_000 };
    await setMonthlyFee(db, admin, other, deps);
    expect((await approve(a.statementId)).refused).toMatchObject([
      { code: "act_edit_total_changed" },
    ]);
    const same = { contractUnitId: a.units[0]!, fromMonth: MONTH, monthlyFeeBani: 95_000 };
    await setMonthlyFee(db, admin, same, deps);
    expect((await approve(a.statementId)).refused).toMatchObject([{ code: "act_edit_outdated" }]);
    expect((await read(a.statementId)).current.netBani).toBe(150_000n);
  });

  it("returns, recalls, resends and withdraws", async () => {
    const a = await actWith([100_000]);
    const fee = (amountBani: string): EditDraft => ({
      kind: "fee",
      contractUnitId: a.units[0]!,
      scope: "onward",
      amountBani,
    });
    await save(a.statementId, [fee("90000")]);
    await send(a.statementId);
    await expect(save(a.statementId, [fee("80000")], 2)).rejects.toMatchObject({
      code: "act_edits_sent",
    });
    const { set } = await recallActEdits(db, accountant, { statementId: a.statementId }, clock);
    expect(set).toMatchObject({ status: "draft", version: 3 });
    await expect(save(a.statementId, [fee("80000")], 1)).rejects.toMatchObject({
      code: "act_edits_changed",
    });
    await save(a.statementId, [fee("80000")], 3);
    await send(a.statementId);
    const sent = await sentOf(a.statementId);
    const back = { setId: sent.id, version: sent.version, note: "ask the client" };
    await returnActEdits(db, head, back, clock);
    await expect(returnActEdits(db, head, back, clock)).rejects.toMatchObject({
      code: "act_edits_changed",
    });
    await save(a.statementId, [fee("70000")]);
    // Typing the old price back leaves nothing to approve.
    expect(await save(a.statementId, [fee("100000")], 1)).toBeNull();
    expect((await actOf(a.statementId)).set).toBeNull();
  });

  it("refuses edits that don't fit, naming the edit", async () => {
    const a = await actWith([100_000]);
    const b = await actWith([100_000]);
    const stop = (from: string, lastDay: string): EditDraft => ({
      kind: "stop_add",
      elevatorId: a.elevators[0]!,
      from,
      lastDay,
      reason: "breakdown",
    });
    await expect(save(a.statementId, [{ kind: "number", number: b.number }])).rejects.toMatchObject(
      {
        code: "number_taken",
        errors: [{ path: expect.stringMatching(/^[0-9a-f-]{36}$/) }],
      },
    );
    await expect(save(a.statementId, [stop("2026-11-02", "2026-11-05")])).rejects.toMatchObject({
      code: "act_edit_dates",
    });
    await expect(
      save(a.statementId, [stop("2026-12-02", "2026-12-05"), stop("2026-12-04", "2026-12-08")]),
    ).rejects.toMatchObject({ code: "idle_overlap" });
    await expect(
      save(a.statementId, [
        { kind: "fee", contractUnitId: b.units[0]!, scope: "onward", amountBani: "1" },
      ]),
    ).rejects.toMatchObject({ code: "elevator_not_on_contract" });
    await expect(
      save(a.statementId, [
        {
          kind: "unit_add",
          elevatorId: null,
          newElevator: {
            buildingId: b.buildingId,
            newBuilding: null,
            kind: "escalator",
            registrationNo: null,
          },
          coverageFrom: "2026-12-01",
          feeBani: "1",
        },
      ]),
    ).rejects.toMatchObject({ code: "act_edit_other_client" });
    expect((await actOf(a.statementId)).set).toBeNull();
  });

  const deletion: EditDraft = { kind: "act_delete", reason: "the client left" };

  it("deletes an act only once approved, and leaves the contract alone", async () => {
    const a = await actWith([100_000, 50_000]);
    const set = (await save(a.statementId, [deletion]))!;
    expect(set).toMatchObject({ netBani: "0", totalBani: "0" });
    // Only tried out: the draft is still there, and sent edits change nothing either.
    expect((await actOf(a.statementId)).act!.netBani).toBe("150000");
    await send(a.statementId);
    expect((await actOf(a.statementId)).act!.netBani).toBe("150000");
    expect((await approve(a.statementId)).refused).toEqual([]);

    expect(await actOf(a.statementId)).toBeUndefined();
    const versions = await bySql<{ status: string }>(
      sql`SELECT status FROM billing.statement_version WHERE statement_id = ${a.statementId}`,
    );
    expect(versions).toEqual([{ status: "cancelled" }]);
    const audit = await bySql<{ reason: string }>(sql`
      SELECT reason FROM audit.audit_log
       WHERE entity_id = ${a.statementId} AND action = 'billing.statement.discard_draft'`);
    expect(audit).toEqual([{ reason: "the client left" }]);
    expect((await getContract(db, admin, a.contractId)).units).toHaveLength(2);
    // The contract still bills, so the next generation makes the act again.
    await generatePeriod(db, admin, { month: MONTH, contractIds: [a.contractId] }, clock);
    expect((await actOf(a.statementId)).act!.netBani).toBe("150000");
  });

  it("lets a deletion be returned or taken back, and never mixes it with other edits", async () => {
    const a = await actWith([100_000]);
    const fee: EditDraft = {
      kind: "fee",
      contractUnitId: a.units[0]!,
      scope: "onward",
      amountBani: "90000",
    };
    await expect(save(a.statementId, [deletion, fee])).rejects.toThrow(/actEditDeleted/);
    await expect(
      save(a.statementId, [{ ...deletion, reason: "x" } as EditDraft]),
    ).rejects.toThrow();
    await save(a.statementId, [deletion]);
    await send(a.statementId);
    const sent = await sentOf(a.statementId);
    const back = { setId: sent.id, version: sent.version, note: "it is needed" };
    await returnActEdits(db, head, back, clock);
    expect(await actOf(a.statementId)).toMatchObject({
      act: { netBani: "100000" },
      set: { status: "returned", decisionNote: "it is needed" },
    });
    // The other edits can follow: nothing of the deletion is left.
    await applied(a.statementId, [fee]);
    expect((await read(a.statementId)).current.netBani).toBe(90_000n);
  });

  it("doesn't delete an act that was computed again meanwhile", async () => {
    const a = await actWith([100_000]);
    await save(a.statementId, [deletion]);
    await send(a.statementId);
    const fee = { contractUnitId: a.units[0]!, fromMonth: MONTH, monthlyFeeBani: 120_000 };
    await setMonthlyFee(db, admin, fee, deps);
    await generatePeriod(db, admin, { month: MONTH, contractIds: [a.contractId] }, clock);
    expect((await approve(a.statementId)).refused).toMatchObject([{ code: "act_edit_outdated" }]);
    expect((await actOf(a.statementId)).act!.netBani).toBe("120000");
  });

  it("deletes the act of a contract that bills nothing any more", async () => {
    const a = await actWith([100_000]);
    await terminateContract(
      db,
      admin,
      { contractId: a.contractId, lastDay: "2026-11-30", reason: "the client left" },
      deps,
    );
    await applied(a.statementId, [deletion]);
    expect(await actOf(a.statementId)).toBeUndefined();
  });

  it("deletes a correction and keeps the approved act", async () => {
    const a = await actWith([100_000]);
    const month = { month: MONTH, statementIds: [a.statementId] };
    expect((await approveStatements(db, accountant, month, clock)).refused).toEqual([]);
    const correct = { statementId: a.statementId, reason: "price was wrong" };
    await createCorrection(db, accountant, correct, clock);
    const view = await actOf(a.statementId);
    expect(view.correction).toBe(true);
    const set = await applied(a.statementId, [deletion]);
    expect(set.netBani).toBe("100000");
    expect(set.edits[0]!.old.approvedTotalBani).toBe(view.act!.totalBani);
    expect((await read(a.statementId)).current).toMatchObject({
      status: "approved",
      netBani: 100_000n,
    });
  });

  it("blocks approving the act and closing the month while edits are open", async () => {
    const a = await actWith([100_000]);
    await save(a.statementId, [
      { kind: "fee", contractUnitId: a.units[0]!, scope: "onward", amountBani: "90000" },
    ]);
    const input = { month: MONTH, statementIds: [a.statementId] };
    expect((await approveStatements(db, accountant, input, clock)).refused).toEqual([
      { statementId: a.statementId, reason: "open_edits" },
    ]);
    expect((await getCloseBlockers(db, accountant, { month: MONTH })).openEdits).toBeGreaterThan(0);
    // A deleted draft keeps its edits in the grid, so they can still be taken back.
    await discardDrafts(db, accountant, { ...input, reason: "made by mistake" }, clock);
    expect(await actOf(a.statementId)).toMatchObject({ act: null, set: { status: "draft" } });
    expect(await save(a.statementId, [], 1)).toBeNull();
    // Deleting the draft is no way around the approval.
    for (const target of [{ contractId: a.contractId }, { buildingId: a.buildingId }]) {
      await expect(assertDirectEdit(db, accountant, target)).rejects.toMatchObject({
        code: "needs_act_edit",
      });
    }
  });

  it("applies the rest of the edits when another act already changed the shared building", async () => {
    const a = await actWith([100_000]);
    const b = await actWith([100_000], { clientId: a.clientId, buildingId: a.buildingId });
    const type = { kind: "building_type", buildingId: a.buildingId, type: "residential" } as const;
    await save(a.statementId, [type]);
    const set = await save(b.statementId, [
      type,
      { kind: "fee", contractUnitId: b.units[0]!, scope: "onward", amountBani: "200000" },
    ]);
    // The approver is told which other act changes with it.
    expect(set!.edits[0]!.old).toEqual({ type: "commercial", alsoOn: a.number });
    await send(a.statementId);
    await send(b.statementId);
    expect((await approve(a.statementId)).refused).toEqual([]);
    expect((await approve(b.statementId)).refused).toEqual([]);
    expect((await actOf(b.statementId)).act!.units[0]).toMatchObject({
      buildingType: "residential",
      feeBani: "200000",
    });
  });

  it("saves several acts at once and tells each refusal on its own", async () => {
    const a = await actWith([100_000]);
    const b = await actWith([100_000]);
    const item = (x: typeof a, version: number) => ({
      statementId: x.statementId,
      setId: null,
      version,
      edits: [
        withId({
          kind: "fee",
          contractUnitId: x.units[0]!,
          scope: "onward",
          amountBani: "90000",
        }),
      ],
    });
    const bad = { ...item(b, 0).edits[0]!, amountBani: "-1" };
    const wrong = { ...item(b, 0), edits: [bad] };
    const saved = await saveManyActEdits(
      db,
      accountant,
      { items: [item(a, 7), wrong, item(b, 0)] },
      clock,
    );
    expect(saved[0]!.result).toEqual({
      code: "act_edits_changed",
      editId: null,
      current: null,
    });
    expect(saved[1]!.result).toEqual({ code: "validation", editId: bad.id });
    expect(saved[2]!.result).toMatchObject({ set: { netBani: "90000" } });
  });

  it("doesn't overwrite or send edits a colleague started again", async () => {
    const a = await actWith([100_000]);
    const fee = (amountBani: string): EditDraft => ({
      kind: "fee",
      contractUnitId: a.units[0]!,
      scope: "onward",
      amountBani,
    });
    const mine = await save(a.statementId, [fee("90000")]);
    await save(a.statementId, [], 1);
    await save(a.statementId, [fee("80000")]);
    const old = { setId: mine!.id, version: 1 };
    const again = { statementId: a.statementId, ...old, edits: [withId(fee("70000"))] };
    await expect(saveActEdits(db, accountant, again, clock)).rejects.toMatchObject({
      code: "act_edits_changed",
    });
    await expect(
      sendActEdits(db, accountant, { month: MONTH, sets: [old] }, clock),
    ).rejects.toMatchObject({ code: "act_edits_changed" });
  });

  it("refuses stops that reach outside the act, and another client's elevator", async () => {
    const a = await actWith([100_000]);
    const other = await actWith([100_000]);
    const stop = (from: string, lastDay: string): EditDraft => ({
      kind: "stop_add",
      elevatorId: a.elevators[0]!,
      from,
      lastDay,
      reason: "breakdown",
    });
    for (const [from, lastDay] of [
      [`${MONTH}-12`, "2027-12-16"],
      ["2025-01-01", `${MONTH}-16`],
    ] as const) {
      await expect(save(a.statementId, [stop(from, lastDay)])).rejects.toMatchObject({
        code: "act_edit_dates",
      });
    }
    await expect(
      save(a.statementId, [
        {
          kind: "unit_add",
          elevatorId: other.elevators[0]!,
          newElevator: null,
          coverageFrom: `${MONTH}-01`,
          feeBani: "100000",
        },
      ]),
    ).rejects.toMatchObject({ code: "act_edit_other_client" });
  });

  it("keeps the tick only while the act stays as it was checked", async () => {
    const a = await actWith([100_000]);
    await checkActs(db, accountant, { statementIds: [a.statementId], checked: true }, clock);
    expect((await actOf(a.statementId)).checked).toBe(true);
    await applied(a.statementId, [
      { kind: "fee", contractUnitId: a.units[0]!, scope: "onward", amountBani: "90000" },
    ]);
    expect((await actOf(a.statementId)).checked).toBe(false);
  });

  it("counts for the start page what waits for each side", async () => {
    const none = { ...accountant, permissions: new Set([]) };
    await expect(countActEdits(db, none)).rejects.toMatchObject({ code: "forbidden" });
    const before = {
      head: await countActEdits(db, head),
      acc: await countActEdits(db, accountant),
    };
    expect(before.head.returned).toBeNull();
    expect(before.acc.waiting).toBeNull();
    const a = await actWith([100_000]);
    await save(a.statementId, [
      { kind: "fee", contractUnitId: a.units[0]!, scope: "onward", amountBani: "90000" },
    ]);
    expect(await countActEdits(db, head)).toEqual(before.head);
    await send(a.statementId);
    expect((await countActEdits(db, head)).waiting).toBe(before.head.waiting! + 1);
    const sent = await sentOf(a.statementId);
    await returnActEdits(
      db,
      head,
      { setId: sent.id, version: sent.version, note: "not now" },
      clock,
    );
    expect(await countActEdits(db, head)).toEqual(before.head);
    const came = (await countActEdits(db, accountant)).returned!;
    expect(came).toEqual({ n: before.acc.returned!.n + 1, month: MONTH });
    // Kept as it is and checked: dealt with, as on the acts page.
    const later = { now: () => new Date(now().getTime() + 60_000) };
    await checkActs(db, accountant, { statementIds: [a.statementId], checked: true }, later);
    expect((await countActEdits(db, accountant)).returned!.n).toBe(before.acc.returned!.n);
  });

  it("holds each side to its own rights", async () => {
    const a = await actWith([100_000]);
    const fee = {
      kind: "fee",
      contractUnitId: a.units[0]!,
      scope: "onward",
      amountBani: "1",
    } as const;
    const input = { statementId: a.statementId, setId: null, version: 0, edits: [withId(fee)] };
    await expect(saveActEdits(db, head, input, clock)).rejects.toMatchObject({ code: "forbidden" });
    await expect(listActs(db, head, { month: MONTH })).rejects.toMatchObject({ code: "forbidden" });
    await expect(listSentActEdits(db, accountant)).rejects.toMatchObject({ code: "forbidden" });
    await save(a.statementId, [fee]);
    await send(a.statementId);
    await expect(approve(a.statementId, {}, accountant)).rejects.toMatchObject({
      code: "forbidden",
    });
    // Nobody approves their own edits, except who may change a billed contract at once.
    const both = {
      ...accountant,
      permissions: new Set([...accountant.permissions, "billing.act_edit.approve" as const]),
    };
    expect((await approve(a.statementId, {}, both)).refused).toMatchObject([
      { code: "act_edit_own" },
    ]);
    expect((await approve(a.statementId, {}, admin)).refused).toEqual([]);
  });

  it("sends direct changes of a billed contract through the edits", async () => {
    const a = await actWith([100_000]);
    const target = { contractId: a.contractId };
    await expect(assertDirectEdit(db, accountant, target)).rejects.toMatchObject({
      code: "needs_act_edit",
    });
    await expect(
      assertDirectEdit(db, accountant, { buildingId: a.buildingId }),
    ).rejects.toMatchObject({ code: "needs_act_edit" });
    await expect(assertDirectEdit(db, admin, target)).resolves.toBeUndefined();
    const place = await newClient();
    await expect(
      assertDirectEdit(db, accountant, { buildingId: place.buildingId }),
    ).resolves.toBeUndefined();
  });

  it("notifies the approver once per batch and the accountant of the decision", async () => {
    const a = await actWith([100_000]);
    const b = await actWith([100_000]);
    for (const x of [a, b]) {
      await save(x.statementId, [
        { kind: "fee", contractUnitId: x.units[0]!, scope: "onward", amountBani: "90000" },
      ]);
    }
    const statementIds = [a.statementId, b.statementId];
    await sendActEdits(
      db,
      accountant,
      { month: MONTH, sets: await setsOf(...statementIds) },
      clock,
    );
    const items = [];
    for (const id of statementIds) {
      const set = await sentOf(id);
      items.push({ setId: set.id, version: set.version, expectedTotalBani: set.totalBani });
    }
    expect((await approveActEdits(db, head, { items }, clock)).approved).toHaveLength(2);
    const notices = await bySql<{ user_id: string; template: string; data: unknown }>(sql`
      SELECT user_id, template, data FROM notifications.notification
       WHERE template LIKE 'billing.act_edits.%' ORDER BY created_at DESC, id DESC LIMIT 6`);
    expect(notices).toContainEqual({
      user_id: head.userId,
      template: "billing.act_edits.sent",
      data: { month: MONTH, count: 2 },
    });
    expect(notices).toContainEqual({
      user_id: accountant.userId,
      template: "billing.act_edits.decided",
      data: { month: MONTH, approved: 2, returned: 0 },
    });
  });
});
