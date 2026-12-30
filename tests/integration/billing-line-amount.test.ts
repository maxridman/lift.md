import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  addManualCharge,
  approveStatements,
  changeLineAmount,
  closePeriod,
  createCorrection,
  createVatRule,
  discardDrafts,
  generatePeriod,
  getPeriodChecklist,
  getStatement,
  isLockedFrom,
  listMonthStatements,
  listPeriods,
  reproduceStatements,
  resetLineAmount,
  saveCompanyProfile,
} from "../../src/modules/billing";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  endCoverage,
  setMonthlyFee,
} from "../../src/modules/register";
import { approveSparePart, recordSparePart } from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/** ADR-104: changing a fee line's amount on a draft, and deleting drafts. */
describeWithDb("billing line amounts and deleting drafts", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  const now = () => new Date("2026-12-25T09:00:00Z");
  const deps = { periodLock: { isLockedFrom }, now };
  const reason = "agreed with the client";

  const withPermissions = (permissions: readonly PermissionCode[]): UserActor => ({
    ...accountant,
    permissions: new Set(permissions),
  });

  /** One contract; its elevators' monthly fees in bani. */
  async function contractWith(fees: number[], type: "commercial" | "residential" = "commercial") {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: `Client ${newId().slice(-8)}`,
      legalAddress: "str. Test 5, Chișinău",
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, accountant, {
      clientId,
      type,
      addressLine: "str. Test 5",
    });
    const { id: contractId } = await createContract(
      db,
      accountant,
      {
        clientId,
        number: `C-${newId().slice(-10)}`,
        signedOn: "2025-12-20",
        validFrom: "2026-01-01",
        idleFeePolicy: "pro_rata_calendar_days",
      },
      deps,
    );
    const units: string[] = [];
    const elevators: string[] = [];
    for (const monthlyFeeBani of fees) {
      const { id: elevatorId } = await createElevator(db, accountant, { buildingId });
      const { id } = await attachElevatorToContract(
        db,
        accountant,
        { contractId, elevatorId, coverageFrom: "2026-01-01" },
        deps,
      );
      await setMonthlyFee(
        db,
        accountant,
        { contractUnitId: id, fromMonth: "2026-01", monthlyFeeBani },
        deps,
      );
      units.push(id);
      elevators.push(elevatorId);
    }
    return { contractId, units, elevators };
  }

  async function statementId(contractId: string, month: string): Promise<string> {
    const { rows } = await db.execute<{ id: string }>(sql`
      SELECT id FROM billing.statement
       WHERE contract_id = ${contractId} AND period_month = ${`${month}-01`}::date`);
    return rows[0]!.id;
  }
  const read = (id: string) => getStatement(db, accountant, { statementId: id });
  const generate = (month: string, contractId: string) =>
    generatePeriod(db, accountant, { month, contractIds: [contractId] }, deps);

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    accountant = {
      kind: "user",
      userId: await createUser(db, { role: "accounting" }),
      role: "accounting",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
    await saveCompanyProfile(
      db,
      accountant,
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

  it("changes one line for this month only and keeps it when generating again", async () => {
    const c = await contractWith([100_000, 50_000]);
    await generate("2026-02", c.contractId);
    const id = await statementId(c.contractId, "2026-02");
    await changeLineAmount(
      db,
      accountant,
      { statementId: id, contractUnitId: c.units[0]!, scope: "month", amountBani: 80_000, reason },
      deps,
    );
    const changed = await read(id);
    expect(changed.needsRegeneration).toBe(false);
    // (800 + 500) lei plus 20 % VAT.
    expect(changed.current).toMatchObject({ netBani: 130_000n, totalBani: 156_000n });
    expect(changed.lines.find((l) => l.sourceId === c.units[0])).toMatchObject({
      netBani: 80_000n,
      computedBani: 100_000n,
      monthlyFeeBani: 100_000n,
    });
    expect(changed.lines.find((l) => l.sourceId === c.units[1])!.computedBani).toBeNull();

    expect(await generate("2026-02", c.contractId)).toMatchObject({ unchanged: 1, regenerated: 0 });
    // The next month bills the contract's fee.
    await generate("2026-03", c.contractId);
    expect((await read(await statementId(c.contractId, "2026-03"))).current.netBani).toBe(150_000n);

    // A second amount replaces the first; a reset returns to the computed one.
    await changeLineAmount(
      db,
      accountant,
      { statementId: id, contractUnitId: c.units[0]!, scope: "month", amountBani: 0, reason },
      deps,
    );
    const free = await read(id);
    expect(free.current.netBani).toBe(50_000n);
    expect(free.current.warnings).toEqual([]);
    const key = { statementId: id, contractUnitId: c.units[0]!, reason };
    await resetLineAmount(db, accountant, key, deps);
    expect((await read(id)).current.netBani).toBe(150_000n);
    await expect(resetLineAmount(db, accountant, key, deps)).rejects.toMatchObject({
      code: "already_removed",
    });

    const { rows } = await db.execute<{ action: string; reason: string }>(sql`
      SELECT action, reason FROM audit.audit_log
       WHERE entity_id = ${id} AND action LIKE 'billing.statement.line_amount.%'
       ORDER BY occurred_at, id`);
    expect(rows).toEqual([
      { action: "billing.statement.line_amount.change", reason },
      { action: "billing.statement.line_amount.change", reason },
      { action: "billing.statement.line_amount.reset", reason },
    ]);
  });

  it("changes the contract's fee from this month on, dropping an amount set by hand", async () => {
    const c = await contractWith([100_000]);
    await generate("2026-02", c.contractId);
    await generate("2026-03", c.contractId);
    const feb = await statementId(c.contractId, "2026-02");
    const mar = await statementId(c.contractId, "2026-03");
    const key = { statementId: mar, contractUnitId: c.units[0]!, reason };
    await changeLineAmount(db, accountant, { ...key, scope: "month", amountBani: 1 }, deps);
    await changeLineAmount(db, accountant, { ...key, scope: "onward", amountBani: 120_000 }, deps);

    const line = (await read(mar)).lines[0]!;
    expect(line).toMatchObject({
      netBani: 120_000n,
      monthlyFeeBani: 120_000n,
      computedBani: null,
    });
    await generate("2026-02", c.contractId);
    expect((await read(feb)).current.netBani).toBe(100_000n);
    await generate("2026-04", c.contractId);
    expect((await read(await statementId(c.contractId, "2026-04"))).current.netBani).toBe(120_000n);
    const { rows } = await db.execute<{ reason: string }>(sql`
      SELECT reason FROM audit.audit_log
       WHERE action = 'register.fee.set' AND entity_id = ${c.units[0]!} AND reason IS NOT NULL`);
    expect(rows).toEqual([{ reason }]);
  });

  it("refuses without the permissions, on an approved statement and for another contract", async () => {
    const c = await contractWith([100_000]);
    const other = await contractWith([100_000]);
    await generate("2026-05", c.contractId);
    const id = await statementId(c.contractId, "2026-05");
    const change = {
      statementId: id,
      contractUnitId: c.units[0]!,
      scope: "month" as const,
      amountBani: 90_000,
      reason,
    };
    const forbidden = { code: "forbidden" };
    await expect(
      changeLineAmount(db, withPermissions(["billing.statement.generate"]), change, deps),
    ).rejects.toMatchObject(forbidden);
    await expect(
      changeLineAmount(db, withPermissions(["billing.statement.manual_line"]), change, deps),
    ).rejects.toMatchObject(forbidden);
    const noFee = withPermissions(["billing.statement.generate", "billing.statement.manual_line"]);
    await expect(
      changeLineAmount(db, noFee, { ...change, scope: "onward" }, deps),
    ).rejects.toMatchObject(forbidden);
    await expect(
      resetLineAmount(db, withPermissions(["billing.read"]), change, deps),
    ).rejects.toMatchObject(forbidden);
    await expect(
      changeLineAmount(db, accountant, { ...change, contractUnitId: other.units[0]! }, deps),
    ).rejects.toMatchObject({ code: "elevator_not_on_contract" });
    await expect(
      changeLineAmount(db, accountant, { ...change, reason: "" }, deps),
    ).rejects.toBeTruthy();

    // Approved: refused until a correction, whose draft takes the change.
    await approveStatements(db, accountant, { month: "2026-05", statementIds: [id] }, deps);
    await expect(changeLineAmount(db, accountant, change, deps)).rejects.toMatchObject({
      code: "not_draft",
    });
    await createCorrection(db, accountant, { statementId: id, reason }, deps);
    await changeLineAmount(db, accountant, change, deps);
    const draft = await read(id);
    expect(draft.current).toMatchObject({ status: "draft", versionNo: 2, netBani: 90_000n });

    // Deleting the correction's draft leaves version 1 in force and drops the
    // amount set for that correction, so the version is not stale.
    const inForce = {
      inputsStale: false,
      needsRegeneration: false,
      current: { status: "approved", versionNo: 1, netBani: 100_000n },
    };
    const drop = { month: "2026-05", statementIds: [id], reason };
    expect(await discardDrafts(db, accountant, drop, deps)).toEqual({
      month: "2026-05",
      discarded: 1,
      emptied: false,
    });
    expect(await read(id)).toMatchObject(inForce);
    const { rows } = await db.execute<{ version_status: string }>(sql`
      SELECT version_status FROM billing.v_public_statement_state WHERE statement_id = ${id}`);
    expect(rows).toEqual([{ version_status: "approved" }]);

    // The contract's fee changed as well: stale until it is changed back.
    const fee = (monthlyFeeBani: number) =>
      setMonthlyFee(
        db,
        accountant,
        { contractUnitId: c.units[0]!, fromMonth: "2026-05", monthlyFeeBani },
        deps,
      );
    await fee(110_000);
    await createCorrection(db, accountant, { statementId: id, reason }, deps);
    await discardDrafts(db, accountant, drop, deps);
    expect(await read(id)).toMatchObject({ ...inForce, inputsStale: true });
    await createCorrection(db, accountant, { statementId: id, reason }, deps);
    await fee(100_000);
    await discardDrafts(db, accountant, drop, deps);
    expect(await read(id)).toMatchObject(inForce);
  });

  it("bills a part approved after its month closed in the current month", async () => {
    const c = await contractWith([100_000]);
    await db.execute(sql`
      INSERT INTO billing.billing_period (month, status, closed_at, closed_by)
      VALUES ('2026-01-01', 'closed', now(), ${accountant.userId})`);
    const { id: part } = await recordSparePart(
      db,
      accountant,
      { elevatorId: c.elevators[0]!, installedOn: "2026-01-15", partName: "Relay", quantity: "1" },
      deps,
    );
    expect(
      await approveSparePart(db, accountant, { sparePartId: part, unitPriceBani: 5_000 }, deps),
    ).toEqual({ billInMonth: "2026-12-01" });
    await db.execute(sql`DELETE FROM billing.billing_period WHERE month = '2026-01-01'`);
    expect(await generate("2026-12", c.contractId)).toMatchObject({ created: 1, failed: [] });
    const late = await read(await statementId(c.contractId, "2026-12"));
    expect(late.current.netBani).toBe(105_000n);
    const { mismatches } = await reproduceStatements(db, accountant, { month: "2026-12" });
    expect(mismatches).toEqual([]);
  });

  it("adds 20 % VAT to a part in a residential building, not to the service (ADR-122)", async () => {
    const c = await contractWith([100_000], "residential");
    const other = await contractWith([100_000], "residential");
    await generate("2026-11", c.contractId);
    await generate("2026-11", other.contractId);
    const { id: part } = await recordSparePart(
      db,
      accountant,
      { elevatorId: c.elevators[0]!, installedOn: "2026-11-15", partName: "Relay", quantity: "2" },
      deps,
    );
    await approveSparePart(db, accountant, { sparePartId: part, unitPriceBani: 50_000 }, deps);
    expect(await generate("2026-11", c.contractId)).toMatchObject({ regenerated: 1 });
    const s = await read(await statementId(c.contractId, "2026-11"));
    expect(s.lines.map((l) => [l.kind, l.netBani, l.vatTreatment, l.vatBani])).toEqual([
      ["service_fee", 100_000n, "exempt", 0n],
      ["spare_part", 100_000n, "standard", 20_000n],
    ]);
    expect(s.current.totalBani).toBe(220_000n);
    expect(s.current.warnings).toEqual([]);

    // A new parts rule leaves acts without parts as they are.
    await createVatRule(db, accountant, {
      buildingType: "residential",
      lineKind: "spare_part",
      treatment: "standard",
      rateBp: 2_000,
      legalBasis: "test",
      effectiveFrom: "2026-11-01",
    });
    expect(await generate("2026-11", other.contractId)).toMatchObject({ unchanged: 1 });
    expect(await generate("2026-11", c.contractId)).toMatchObject({ regenerated: 1 });
  });

  it("never bills a part again when one of the elevator's two contracts is recomputed", async () => {
    const a = await contractWith([100_000]);
    const b = await contractWith([]);
    await endCoverage(db, accountant, { contractUnitId: a.units[0]!, lastDay: "2026-09-10" }, deps);
    const { id: unitB } = await attachElevatorToContract(
      db,
      accountant,
      { contractId: b.contractId, elevatorId: a.elevators[0]!, coverageFrom: "2026-09-11" },
      deps,
    );
    await setMonthlyFee(
      db,
      accountant,
      { contractUnitId: unitB, fromMonth: "2026-09", monthlyFeeBani: 100_000 },
      deps,
    );
    const { id: part } = await recordSparePart(
      db,
      accountant,
      { elevatorId: a.elevators[0]!, installedOn: "2026-09-15", partName: "Relay", quantity: "1" },
      deps,
    );
    await approveSparePart(db, accountant, { sparePartId: part, unitPriceBani: 5_000 }, deps);
    await generatePeriod(
      db,
      accountant,
      { month: "2026-09", contractIds: [a.contractId, b.contractId] },
      deps,
    );
    const idA = await statementId(a.contractId, "2026-09");
    const parts = async (id: string) =>
      (await read(id)).lines.filter((l) => l.kind === "spare_part").length;
    expect(await parts(await statementId(b.contractId, "2026-09"))).toBe(1);
    await changeLineAmount(
      db,
      accountant,
      { statementId: idA, contractUnitId: a.units[0]!, scope: "month", amountBani: 1_000, reason },
      deps,
    );
    expect(await parts(idA)).toBe(0);
  });

  it("changes nothing when the engine refuses the contract", async () => {
    const c = await contractWith([100_000]);
    await generate("2026-06", c.contractId);
    const id = await statementId(c.contractId, "2026-06");
    // The same elevator twice in one month is what the engine refuses.
    await endCoverage(db, accountant, { contractUnitId: c.units[0]!, lastDay: "2026-06-10" }, deps);
    await attachElevatorToContract(
      db,
      accountant,
      { contractId: c.contractId, elevatorId: c.elevators[0]!, coverageFrom: "2026-06-11" },
      deps,
    );
    await expect(
      changeLineAmount(
        db,
        accountant,
        { statementId: id, contractUnitId: c.units[0]!, scope: "month", amountBani: 1, reason },
        deps,
      ),
    ).rejects.toMatchObject({ code: "statement_not_computed" });
    const { rows } = await db.execute(sql`
      SELECT 1 FROM billing.fee_override WHERE contract_id = ${c.contractId}`);
    expect(rows).toEqual([]);
  });

  it("deletes a month's drafts, shows it as not generated, and generates it again", async () => {
    const a = await contractWith([100_000]);
    const b = await contractWith([200_000]);
    const month = "2026-07";
    for (const c of [a, b]) await generate(month, c.contractId);
    const idA = await statementId(a.contractId, month);
    const idB = await statementId(b.contractId, month);
    await changeLineAmount(
      db,
      accountant,
      { statementId: idA, contractUnitId: a.units[0]!, scope: "month", amountBani: 70_000, reason },
      deps,
    );
    // A flagged draft must not leave its flag behind.
    await addManualCharge(
      db,
      accountant,
      {
        statementId: idB,
        elevatorId: b.elevators[0]!,
        description: "Extra work",
        quantity: "1",
        unit: "buc",
        unitPriceBani: 1000,
        reason,
      },
      deps,
    );

    await expect(
      discardDrafts(db, withPermissions(["billing.read"]), { month, reason }, deps),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      discardDrafts(db, accountant, { month, statementIds: [idA, newId()], reason }, deps),
    ).rejects.toMatchObject({ code: "not_draft" });
    expect(
      await discardDrafts(db, accountant, { month, statementIds: [idA], reason }, deps),
    ).toEqual({ month, discarded: 1, emptied: false });
    expect((await listMonthStatements(db, accountant, { month })).map((r) => r.id)).toEqual([idB]);

    expect(await discardDrafts(db, accountant, { month, reason }, deps)).toEqual({
      month,
      discarded: 1,
      emptied: true,
    });
    const summary = (await listPeriods(db, accountant, { now })).find((p) => p.month === month);
    expect(summary).toMatchObject({ status: "not_generated", statements: 0, totalBani: 0n });
    expect((await getPeriodChecklist(db, accountant, { month })).statements).toMatchObject({
      statements: 0,
      drafts: 0,
      needsRegeneration: 0,
    });
    await expect(discardDrafts(db, accountant, { month, reason }, deps)).rejects.toMatchObject({
      code: "not_draft",
    });
    await expect(closePeriod(db, accountant, { month }, deps)).rejects.toMatchObject({
      code: "period_not_generated",
    });

    // Generated again: a new version, with the amount set by hand still there.
    expect(await generate(month, a.contractId)).toMatchObject({ created: 1 });
    expect((await read(idA)).current).toMatchObject({
      status: "draft",
      versionNo: 2,
      netBani: 70_000n,
    });
  });

  it("refuses everything in a closed month and keeps the row written once", async () => {
    const c = await contractWith([100_000]);
    const month = "2026-08";
    await generate(month, c.contractId);
    const id = await statementId(c.contractId, month);
    const key = { statementId: id, contractUnitId: c.units[0]!, reason };
    await changeLineAmount(db, accountant, { ...key, scope: "month", amountBani: 5 }, deps);
    await expect(
      db.execute(
        sql`UPDATE billing.fee_override SET amount_bani = 6 WHERE contract_id = ${c.contractId}`,
      ),
    ).rejects.toBeTruthy();
    await db.execute(sql`
      UPDATE billing.billing_period SET status = 'closed', closed_at = now(), closed_by = ${accountant.userId}
       WHERE month = '2026-08-01'`);
    const locked = { code: "period_locked" };
    await expect(
      changeLineAmount(db, accountant, { ...key, scope: "month", amountBani: 7 }, deps),
    ).rejects.toMatchObject(locked);
    await expect(resetLineAmount(db, accountant, key, deps)).rejects.toMatchObject(locked);
    await expect(discardDrafts(db, accountant, { month, reason }, deps)).rejects.toMatchObject(
      locked,
    );
  });

  it("reproduces every version, amounts set by hand included", async () => {
    const all = await reproduceStatements(db, accountant);
    expect(all.checked).toBeGreaterThan(5);
    expect(all.mismatches).toEqual([]);
  });
});
