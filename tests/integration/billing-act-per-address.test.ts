import { readFile } from "node:fs/promises";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  type ActEditInput,
  addManualCharge,
  approveActEdits,
  approveStatements,
  changeLineAmount,
  createCorrection,
  decideDeferral,
  discardDrafts,
  generatePeriod,
  getCloseBlockers,
  getStatement,
  contractActsFrom,
  isLockedFrom,
  lateBillingMonth,
  listActs,
  listMonthStatements,
  listSentActEdits,
  recordPayment,
  removeManualCharge,
  requestDeferral,
  saveActEdits,
  saveCompanyProfile,
  sendActEdits,
  splitStatement,
  voidPayment,
} from "../../src/modules/billing";
import { recordAudit } from "../../src/modules/audit";
import { insertSubmission } from "../../src/modules/billing/db/efactura";
import { selectComparisonRows } from "../../src/modules/billing/db/reproduce";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  setMonthlyFee,
  setStatementCycle,
} from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

type EditDraft = ActEditInput extends infer E ? (E extends unknown ? Omit<E, "id"> : never) : never;

/** ADR-115: a contract with elevators at several addresses gets an act for each, and one invoice. */
describeWithDb("one act per address", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let other: UserActor;
  const now = () => new Date("2026-12-29T09:00:00Z");
  const clock = { now };
  const deps = { periodLock: { isLockedFrom }, contractActs: { from: contractActsFrom }, now };
  const MONTH = "2026-12";
  const reason = "test reason";

  const user = async (): Promise<UserActor> => ({
    kind: "user",
    userId: await createUser(db, { role: "global_admin" }),
    role: "global_admin",
    permissions: new Set<PermissionCode>(PERMISSION_CODES),
    requestId: newId(),
  });

  const building = async (clientId: string, addressLine: string) =>
    (await createBuilding(db, admin, { clientId, type: "commercial", addressLine })).id;

  async function attach(contractId: string, buildingId: string, monthlyFeeBani: number) {
    const { id: elevatorId } = await createElevator(db, admin, { buildingId });
    const coverage = { contractId, elevatorId, coverageFrom: "2026-01-01" };
    const { id: unitId } = await attachElevatorToContract(db, admin, coverage, deps);
    const fee = { contractUnitId: unitId, fromMonth: "2026-01", monthlyFeeBani };
    await setMonthlyFee(db, admin, fee, deps);
    return { elevatorId, unitId };
  }

  /** A contract with one elevator per address, "str. A 1", "str. A 2" and so on. */
  async function contractWith(...fees: number[]) {
    const { id: clientId } = await createClient(db, admin, {
      legalName: `Client ${newId().slice(-8)}`,
      legalAddress: "str. Test 5, Chișinău",
      documentLocale: "ro",
    });
    const { id: contractId } = await createContract(
      db,
      admin,
      {
        clientId,
        number: `C-${newId().slice(-10)}`,
        signedOn: "2025-12-20",
        validFrom: "2026-01-01",
        idleFeePolicy: "pro_rata_calendar_days",
      },
      deps,
    );
    const places = [];
    for (const [i, fee] of fees.entries()) {
      const buildingId = await building(clientId, `str. A ${i + 1}`);
      places.push({ buildingId, ...(await attach(contractId, buildingId, fee)) });
    }
    return { clientId, contractId, places };
  }
  type Contract = Awaited<ReturnType<typeof contractWith>>;

  const generate = (c: Contract, month = MONTH) =>
    generatePeriod(db, admin, { month, contractIds: [c.contractId] }, clock);
  /** The contract's acts of the month that hold something, by address. */
  const actsOf = async (c: Contract, month = MONTH) =>
    (await listMonthStatements(db, admin, { month })).filter((s) => s.contractId === c.contractId);
  const read = (statementId: string) => getStatement(db, admin, { statementId });
  const approve = (statementIds: string[], month = MONTH) =>
    approveStatements(db, admin, { month, statementIds }, clock);

  /** An act for the whole contract, as before ADR-115: a draft over all its addresses. */
  async function wholeAct() {
    const c = await contractWith(100_000);
    await generate(c);
    const [act] = await actsOf(c);
    await db.execute(sql`ALTER TABLE billing.statement DISABLE TRIGGER statement_guard`);
    await db.execute(
      sql`UPDATE billing.statement SET building_id = NULL, needs_regeneration = true WHERE id = ${act!.id}`,
    );
    await db.execute(sql`ALTER TABLE billing.statement ENABLE TRIGGER statement_guard`);
    const buildingId = await building(c.clientId, "str. A 2");
    c.places.push({ buildingId, ...(await attach(c.contractId, buildingId, 50_000)) });
    // Any change of the draft takes the second address in, still as one act.
    await amount(act!.id, c.places[0]!.unitId, 90_000);
    expect(await actsOf(c)).toMatchObject([{ id: act!.id, netBani: 140_000n, address: null }]);
    return { c, statementId: act!.id };
  }
  /** Approves the whole act as it was before the change, with its number and invoice. */
  async function issueWhole(statementId: string) {
    await generateFlagsOff(statementId);
    await db.execute(sql`
      UPDATE billing.statement_version SET status = 'approved', issue_date = '2026-12-31',
             due_date = '2026-12-31', approved_by = ${admin.userId}, approved_at = now()
       WHERE statement_id = ${statementId} AND status = 'draft'`);
    wholeNumber += 1;
    await db.execute(sql`
      UPDATE billing.statement s SET live_version_id = v.id, number = ${`SW-2026-${wholeNumber}`},
             issue_date = '2026-12-31', due_date = '2026-12-31', total_bani = v.total_bani
        FROM billing.statement_version v
       WHERE s.id = ${statementId} AND v.statement_id = s.id AND v.status = 'approved'`);
  }
  let wholeNumber = 90_000;
  /** Changes what the month bills behind an approved act's back. */
  const amountOutside = (contractUnitId: string, contractId: string) =>
    db.execute(sql`
      UPDATE billing.fee_override SET removed_at = now(), removed_by = ${admin.userId},
             remove_reason = ${reason}
       WHERE contract_unit_id = ${contractUnitId} AND contract_id = ${contractId}`);
  const generateFlagsOff = (statementId: string) =>
    db.execute(
      sql`UPDATE billing.statement SET needs_regeneration = false WHERE id = ${statementId}`,
    );
  const amount = (statementId: string, contractUnitId: string, amountBani: number) =>
    changeLineAmount(
      db,
      admin,
      { statementId, contractUnitId, amountBani, scope: "month", reason },
      deps,
    );

  const save = (statementId: string, edits: EditDraft[]) =>
    saveActEdits(
      db,
      admin,
      { statementId, setId: null, version: 0, edits: edits.map((e) => ({ id: newId(), ...e })) },
      clock,
    );
  async function sendAndApprove(statementId: string) {
    const { set } = (await listActs(db, admin, { month: MONTH })).find(
      (a) => a.statementId === statementId,
    )!;
    const sets = [{ setId: set!.id, version: set!.version }];
    await sendActEdits(db, admin, { month: MONTH, sets }, clock);
    const sent = (await listSentActEdits(db, other)).items.find(
      (i) => i.statementId === statementId,
    )!.set!;
    const item = { setId: sent.id, version: sent.version, expectedTotalBani: sent.totalBani };
    expect((await approveActEdits(db, other, { items: [item] }, clock)).refused).toEqual([]);
  }
  const addAt = (buildingId: string): EditDraft => ({
    kind: "unit_add",
    elevatorId: null,
    newElevator: {
      buildingId,
      newBuilding: null,
      kind: "passenger_elevator",
      registrationNo: null,
    },
    coverageFrom: "2026-12-01",
    feeBani: "30000",
  });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    admin = await user();
    other = await user();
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

  it("makes an act for each address and one invoice for the client", async () => {
    const c = await contractWith(100_000, 50_000);
    expect(await generate(c)).toMatchObject({ created: 2 });
    const acts = await actsOf(c);
    expect(acts.map((a) => [a.address, a.netBani])).toEqual([
      ["str. A 1, Chișinău", 100_000n],
      ["str. A 2, Chișinău", 50_000n],
    ]);
    expect(await generate(c)).toMatchObject({ created: 0, unchanged: 2 });

    const { approved, refused, invoices } = await approve(acts.map((a) => a.id));
    expect(refused).toEqual([]);
    expect(invoices).toBe(1);
    // Numbered by address, and each printed act lists its own elevator only.
    expect(approved.map((a) => a.statementId)).toEqual(acts.map((a) => a.id));
    const { rows } = await db.execute<{ total: string; acts: number }>(sql`
      SELECT i.total_bani::text AS total,
             (SELECT count(*)::int FROM billing.invoice_statement x WHERE x.invoice_id = i.id) AS acts
        FROM billing.invoice i WHERE i.client_id = ${c.clientId}`);
    expect(rows).toEqual([{ total: "180000", acts: 2 }]);
    const { rows: printed } = await db.execute<{ elevators: { id: string }[] }>(sql`
      SELECT snapshot #> '{document,elevators}' AS elevators FROM billing.statement_version
       WHERE id = ${approved[1]!.versionId}`);
    expect(printed[0]!.elevators.map((e) => e.id)).toEqual([c.places[1]!.elevatorId]);
  });

  it("compares each act with its own address a month before", async () => {
    const c = await contractWith(100_000, 50_000);
    await generate(c, "2026-11");
    await generate(c);
    expect((await actsOf(c)).map((a) => a.previousTotalBani)).toEqual([120_000n, 60_000n]);
  });

  it("changes one act without touching the other or bringing a deleted one back", async () => {
    const c = await contractWith(100_000, 50_000, 20_000);
    await generate(c);
    const [first, second, third] = await actsOf(c);
    await amount(second!.id, c.places[1]!.unitId, 40_000);
    await discardDrafts(db, admin, { month: MONTH, statementIds: [third!.id], reason }, deps);

    await amount(first!.id, c.places[0]!.unitId, 90_000);
    await expect(amount(first!.id, c.places[1]!.unitId, 1)).rejects.toMatchObject({
      code: "elevator_not_on_contract",
    });
    await save(first!.id, [
      { kind: "fee", contractUnitId: c.places[0]!.unitId, scope: "month", amountBani: "80000" },
    ]);
    await sendAndApprove(first!.id);
    await generatePeriod(db, admin, { month: MONTH, statementIds: [first!.id] }, clock);
    expect((await actsOf(c)).map((a) => [a.id, a.netBani])).toEqual([
      [first!.id, 80_000n],
      [second!.id, 40_000n],
    ]);
    // Closing says which address has no act; generating the contract makes it again.
    expect((await getCloseBlockers(db, admin, { month: MONTH })).notBilled).toContainEqual({
      contractId: c.contractId,
      number: expect.any(String),
      address: "str. A 3, Chișinău",
    });
    await generate(c);
    expect(await actsOf(c)).toHaveLength(3);
  });

  it("corrects one address, and dropping the correction keeps the other's amounts", async () => {
    const c = await contractWith(100_000, 50_000);
    await generate(c);
    const [first, second] = await actsOf(c);
    await approve([second!.id]);
    await amount(first!.id, c.places[0]!.unitId, 90_000);
    await createCorrection(db, admin, { statementId: second!.id, reason }, clock);
    await amount(second!.id, c.places[1]!.unitId, 45_000);
    await discardDrafts(db, admin, { month: MONTH, statementIds: [second!.id], reason }, deps);
    await generate(c);
    expect((await actsOf(c)).map((a) => [a.netBani, a.inputsStale])).toEqual([
      [90_000n, false],
      [50_000n, false],
    ]);
  });

  it("puts work entered by hand on the act of its elevator", async () => {
    const c = await contractWith(100_000, 50_000);
    await generate(c);
    const [first, second] = await actsOf(c);
    const charge = {
      statementId: second!.id,
      description: "Extra work",
      quantity: "1",
      unit: "buc",
      unitPriceBani: 10_000,
      reason,
    };
    await expect(
      addManualCharge(db, admin, { ...charge, elevatorId: c.places[0]!.elevatorId }, deps),
    ).rejects.toMatchObject({ code: "elevator_not_on_contract" });
    const { chargeId } = await addManualCharge(
      db,
      admin,
      { ...charge, elevatorId: c.places[1]!.elevatorId },
      deps,
    );
    await generate(c);
    expect((await actsOf(c)).map((a) => a.netBani)).toEqual([100_000n, 60_000n]);
    await removeManualCharge(db, admin, { chargeId, reason }, deps);
    expect((await read(first!.id)).needsRegeneration).toBe(false);
    expect((await read(second!.id)).needsRegeneration).toBe(true);
  });

  it("gives an elevator added at a new address its own act, and refuses one that has an act", async () => {
    const c = await contractWith(100_000, 50_000);
    await generate(c);
    const [first] = await actsOf(c);
    await expect(save(first!.id, [addAt(c.places[1]!.buildingId)])).rejects.toMatchObject({
      code: "act_edit_other_act",
    });
    const { set } = await save(first!.id, [addAt(await building(c.clientId, "str. A 9"))]);
    // This act and the new one together, with VAT; the act that exists doesn't count.
    expect(set).toMatchObject({ beforeTotalBani: "120000", totalBani: "156000" });
    await sendAndApprove(first!.id);
    expect((await actsOf(c)).map((a) => [a.address, a.netBani])).toEqual([
      ["str. A 1, Chișinău", 100_000n],
      ["str. A 2, Chișinău", 50_000n],
      ["str. A 9, Chișinău", 30_000n],
    ]);
  });

  it("takes a quarter's late part while its own address is not approved", async () => {
    const c = await contractWith(100_000, 50_000);
    const cycle = { contractId: c.contractId, cycle: "quarter" as const, fromMonth: "2027-01" };
    await setStatementCycle(db, admin, cycle, deps);
    await generate(c, "2027-03");
    await approve([(await actsOf(c, "2027-03"))[0]!.id], "2027-03");
    const month = (i: number) =>
      db.transaction((tx) =>
        lateBillingMonth(tx, {
          elevatorId: c.places[i]!.elevatorId,
          installedOn: "2027-01-15",
        }),
      );
    expect(await month(0)).toBeNull();
    expect(await month(1)).toBe("2027-03-01");
  });

  describe("an act for the whole contract, from before", () => {
    it("is not approved, and is split when the month is generated", async () => {
      const { c, statementId } = await wholeAct();
      expect((await approve([statementId])).refused).toEqual([
        { statementId, reason: "needs_regeneration" },
      ]);
      // The person ticked just this one: both addresses still get their act.
      const result = await generatePeriod(
        db,
        admin,
        { month: MONTH, statementIds: [statementId] },
        clock,
      );
      expect(result).toMatchObject({ created: 2, cancelled: 1 });
      const acts = await actsOf(c);
      expect(acts.map((a) => a.netBani)).toEqual([90_000n, 50_000n]);
      expect((await approve(acts.map((a) => a.id))).refused).toEqual([]);
    });

    it("waits with splitting until its edits are decided", async () => {
      const { c, statementId } = await wholeAct();
      await save(statementId, [
        { kind: "fee", contractUnitId: c.places[1]!.unitId, scope: "month", amountBani: "40000" },
      ]);
      await generate(c);
      expect((await actsOf(c)).map((a) => a.id)).toEqual([statementId]);
      await sendAndApprove(statementId);
      expect((await actsOf(c)).map((a) => a.netBani)).toEqual([130_000n]);
      await generate(c);
      expect((await actsOf(c)).map((a) => a.netBani)).toEqual([90_000n, 40_000n]);
    });

    it("gets its address in the migration only when it bills a single one", async () => {
      const whole = await wholeAct();
      const single = await contractWith(70_000);
      await generate(single);
      const id = (await actsOf(single))[0]!.id;
      // An issued act over two addresses that e-Factura rejected, corrected for one of them.
      const rejected = await wholeAct();
      const live = (await read(rejected.statementId)).current.id;
      const file = await readFile("drizzle/0126_billing_act_per_address.sql", "utf8");
      const steps = file.split("--> statement-breakpoint").filter((s) => s.includes("\nUPDATE "));
      expect(steps).toHaveLength(2);
      const ids = [whole.statementId, id, rejected.statementId];
      const rows = await db
        .transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL session_replication_role = replica`);
          await tx.execute(
            sql`UPDATE billing.statement SET building_id = NULL, needs_regeneration = false
                 WHERE id IN (${sql.join(ids, sql`, `)})`,
          );
          await tx.execute(sql`
            UPDATE billing.statement_version SET status = 'rejected', issue_date = '2026-12-31',
                   due_date = '2026-12-31', approved_by = ${admin.userId}, approved_at = now()
             WHERE id = ${live}`);
          await tx.execute(sql`
            UPDATE billing.statement SET live_version_id = ${live}, number = 'SW-2026-90002',
                   issue_date = '2026-12-31', due_date = '2026-12-31'
             WHERE id = ${rejected.statementId}`);
          await tx.execute(sql`
            INSERT INTO billing.statement_version
            SELECT (jsonb_populate_record(v, jsonb_build_object('id', gen_random_uuid(),
                      'version_no', 2, 'status', 'draft',
                      'issue_date', NULL, 'due_date', NULL, 'approved_by', NULL, 'approved_at', NULL))).*
              FROM billing.statement_version v WHERE v.id = ${live}`);
          await tx.execute(sql`
            INSERT INTO billing.statement_line
            SELECT (jsonb_populate_record(l, jsonb_build_object('id', gen_random_uuid(),
                      'statement_version_id', (SELECT v.id FROM billing.statement_version v
                        WHERE v.statement_id = ${rejected.statementId} AND v.version_no = 2)))).*
              FROM billing.statement_line l
             WHERE l.statement_version_id = ${live} AND l.line_no = 1`);
          for (const step of steps) await tx.execute(sql.raw(step));
          const found = await tx.execute<{ id: string; building_id: string; flagged: boolean }>(sql`
            SELECT id, building_id, needs_regeneration AS flagged FROM billing.statement
             WHERE id IN (${sql.join(ids, sql`, `)})`);
          throw Object.assign(new Error("undo"), { rows: found.rows });
        })
        .catch((e: { rows?: { id: string }[] }) => {
          if (!e.rows) throw e;
          return e.rows;
        });
      expect(ids.map((x) => rows.find((r) => r.id === x))).toMatchObject([
        { building_id: null, flagged: true },
        { building_id: single.places[0]!.buildingId, flagged: false },
        { building_id: null, flagged: false },
      ]);
    });

    it("stays whole once issued, also when corrected", async () => {
      const { c, statementId } = await wholeAct();
      await issueWhole(statementId);
      expect(await generate(c)).toMatchObject({ created: 0, unchanged: 1 });
      await createCorrection(db, admin, { statementId, reason }, clock);
      expect(await actsOf(c)).toMatchObject([{ id: statementId, netBani: 140_000n }]);
      expect((await approve([statementId])).refused).toEqual([]);
      // Next month is by address, each compared with its lines of the whole act.
      await generate(c, "2027-01");
      expect((await actsOf(c, "2027-01")).map((a) => a.previousTotalBani)).toEqual([
        108_000n,
        60_000n,
      ]);
    });

    describe("split by address once issued", () => {
      const split = (statementId: string, ctx = admin) =>
        splitStatement(db, ctx, { statementId, reason }, clock);
      const issued = async () => {
        const w = await wholeAct();
        await issueWhole(w.statementId);
        return w;
      };
      const invoices = async (clientId: string) =>
        (
          await db.execute<{ id: string; status: string; total: string; acts: number }>(sql`
            SELECT i.id, i.status, i.total_bani::text AS total,
                   (SELECT count(*)::int FROM billing.invoice_statement x WHERE x.invoice_id = i.id) AS acts
              FROM billing.invoice i WHERE i.client_id = ${clientId} ORDER BY i.version_no`)
        ).rows;
      const debts = async (clientId: string) =>
        (
          await db.execute<{ total: string }>(sql`
            SELECT total_bani::text AS total FROM billing.v_item WHERE client_id = ${clientId}
             ORDER BY total_bani DESC`)
        ).rows.map((r) => r.total);

      it("replaces it with an approved act per address, same total, one invoice", async () => {
        const { c, statementId } = await issued();
        // Corrected and approved again, as it happened: still whole, with an invoice.
        await createCorrection(db, admin, { statementId, reason }, clock);
        await approve([statementId]);
        const old = await read(statementId);
        expect(old).toMatchObject({ severalAddresses: true, replacedByAddress: false });
        expect(await debts(c.clientId)).toEqual(["168000"]);

        const result = await split(statementId);
        const acts = await actsOf(c);
        expect(acts.map((a) => [a.address, a.netBani, a.status])).toEqual([
          ["str. A 1, Chișinău", 90_000n, "approved"],
          ["str. A 2, Chișinău", 50_000n, "approved"],
        ]);
        expect(result.acts).toEqual(acts.map((a) => ({ statementId: a.id, number: a.number })));
        expect(acts.map((a) => a.number)).not.toContain(old.number);
        expect((await read(acts[0]!.id)).current.issueDate).toBe("2026-12-31");
        expect(await debts(c.clientId)).toEqual(["108000", "60000"]);
        expect(await invoices(c.clientId)).toMatchObject([
          { status: "draft", total: "168000", acts: 2 },
        ]);

        expect(await read(statementId)).toMatchObject({
          number: old.number,
          replacedByAddress: true,
          current: { status: "superseded" },
        });
        expect(await generate(c)).toMatchObject({ created: 0, unchanged: 2, cancelled: 0 });
        const compared = (await selectComparisonRows(db, MONTH)).filter(
          (r) => r.clientId === c.clientId,
        );
        expect(compared.map((r) => r.netBani)).toEqual([90_000n, 50_000n]);
        const counted = await db.execute(
          sql`SELECT 1 FROM billing.v_public_statement_state WHERE statement_id = ${statementId}`,
        );
        expect(counted.rows).toEqual([]);
        const charge = {
          statementId,
          elevatorId: c.places[0]!.elevatorId,
          description: "Extra work",
          quantity: "1",
          unit: "buc",
          unitPriceBani: 10_000,
          reason,
        };
        await expect(addManualCharge(db, admin, charge, deps)).rejects.toMatchObject({
          code: "act_split_already",
        });
        await expect(split(statementId)).rejects.toMatchObject({ code: "not_approved" });
        await expect(split(acts[0]!.id)).rejects.toMatchObject({ code: "act_split_single" });
      });

      it("withdraws an invoice issued but not sent, and drafts a new one", async () => {
        const { c, statementId } = await issued();
        await createCorrection(db, admin, { statementId, reason }, clock);
        await approve([statementId]);
        await db.execute(
          sql`UPDATE billing.invoice SET status = 'approved' WHERE client_id = ${c.clientId}`,
        );
        await split(statementId);
        expect(await invoices(c.clientId)).toMatchObject([
          { status: "superseded", acts: 1 },
          { status: "draft", total: "168000", acts: 2 },
        ]);
      });

      it("is refused, changing nothing, once somebody relies on it", async () => {
        const { c, statementId } = await issued();
        const refused = async (code: string) => {
          await expect(split(statementId)).rejects.toMatchObject({ code });
          expect((await actsOf(c)).map((a) => a.id)).toEqual([statementId]);
        };
        const payment = {
          clientId: c.clientId,
          receivedOn: "2026-12-29",
          amountBani: 100,
          method: "cash" as const,
        };
        const { paymentId } = await recordPayment(db, admin, payment, deps);
        await refused("act_split_paid");
        await voidPayment(db, admin, { paymentId, reason }, deps);

        const { id: deferralId } = await requestDeferral(
          db,
          admin,
          { kind: "statement", id: statementId, toDue: "2027-02-15", reason, fileIds: [] },
          deps,
        );
        await refused("act_split_deferred");
        await decideDeferral(
          db,
          other,
          { id: deferralId, version: 1, decision: "rejected", note: "Not agreed" },
          deps,
        );

        await amountOutside(c.places[0]!.unitId, c.contractId);
        await refused("act_split_changed");
        await createCorrection(db, admin, { statementId, reason }, clock);
        await refused("draft_exists");
        await approve([statementId]);

        await db.execute(
          sql`UPDATE billing.invoice SET status = 'approved' WHERE client_id = ${c.clientId}`,
        );
        await db.execute(
          sql`UPDATE billing.invoice SET status = 'exported' WHERE client_id = ${c.clientId}`,
        );
        await refused("act_split_sent");
      });

      it("is refused when an earlier invoice was already sent by hand", async () => {
        const { c, statementId } = await issued();
        await createCorrection(db, admin, { statementId, reason }, clock);
        await approve([statementId]);
        const [invoice] = await invoices(c.clientId);
        // Exported, corrected and issued again: only the audit row still says it was sent.
        await db.transaction((tx) =>
          recordAudit(tx, admin, {
            action: "billing.invoice.mark_exported",
            entityType: "invoice",
            entityId: invoice!.id,
          }),
        );
        for (const status of ["approved", "superseded"]) {
          await db.execute(
            sql`UPDATE billing.invoice SET status = ${status} WHERE id = ${invoice!.id}`,
          );
        }
        await expect(split(statementId)).rejects.toMatchObject({ code: "act_split_sent" });
      });

      it("is refused when it bills one address only", async () => {
        const c = await contractWith(70_000);
        await generate(c);
        const statementId = (await actsOf(c))[0]!.id;
        await db.transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL session_replication_role = replica`);
          await tx.execute(
            sql`UPDATE billing.statement SET building_id = NULL WHERE id = ${statementId}`,
          );
        });
        await issueWhole(statementId);
        expect(await read(statementId)).toMatchObject({ severalAddresses: false });
        await expect(split(statementId)).rejects.toMatchObject({ code: "act_split_single" });
        expect((await actsOf(c)).map((a) => a.id)).toEqual([statementId]);
      });

      it("waits for an upload being queued, then sees it", async () => {
        const { c, statementId } = await issued();
        await createCorrection(db, admin, { statementId, reason }, clock);
        await approve([statementId]);
        await db.execute(
          sql`UPDATE billing.invoice SET status = 'approved' WHERE client_id = ${c.clientId}`,
        );
        const [invoice] = await invoices(c.clientId);
        let attempt: Promise<unknown> | undefined;
        await db.transaction(async (tx) => {
          await tx.execute(
            sql`SELECT 1 FROM billing.invoice WHERE id = ${invoice!.id} FOR NO KEY UPDATE`,
          );
          attempt = split(statementId).catch((e: unknown) => e);
          await new Promise((resolve) => setTimeout(resolve, 300));
          await insertSubmission(tx, {
            id: newId(),
            invoiceId: invoice!.id,
            gateway: "fake",
            by: admin.userId,
            at: now(),
          });
        });
        expect(await attempt).toMatchObject({ code: "act_split_sent" });
      });

      it("needs the rights to correct, approve and generate", async () => {
        const { statementId } = await issued();
        for (const missing of [
          "billing.statement.correct",
          "billing.statement.approve",
          "billing.statement.generate",
        ] as const) {
          const permissions = new Set(admin.permissions);
          permissions.delete(missing);
          await expect(split(statementId, { ...admin, permissions })).rejects.toMatchObject({
            status: 403,
          });
        }
      });

      it("is refused in a closed month", async () => {
        const { statementId } = await issued();
        const closed = db.transaction(async (tx) => {
          await tx.execute(sql`
            UPDATE billing.billing_period SET status = 'closed', closed_at = now(),
                   closed_by = ${admin.userId} WHERE month = '2026-12-01'`);
          await splitStatement(tx, admin, { statementId, reason }, clock);
        });
        await expect(closed).rejects.toMatchObject({ code: "period_locked" });
      });

      it("leaves the database no other way to take an approved act out of force", async () => {
        const { statementId } = await issued();
        const update = (set: ReturnType<typeof sql>) =>
          db.execute(sql`UPDATE billing.statement SET ${set} WHERE id = ${statementId}`);
        await expect(update(sql`live_version_id = NULL`)).rejects.toThrow();
        await expect(update(sql`split_at = now()`)).rejects.toThrow();
        await split(statementId);
        await expect(update(sql`split_at = NULL`)).rejects.toThrow();
      });
    });
  });
});
