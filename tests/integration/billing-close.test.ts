import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  approveStatements,
  addManualCharge,
  closePeriod,
  createCorrection,
  createVatRule,
  removeManualCharge,
  generatePeriod,
  getCloseBlockers,
  isLockedFrom,
  reopenPeriod,
  exportPeriodComparisonXlsx,
  reproduceStatements,
  saveCompanyProfile,
} from "../../src/modules/billing";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  setMonthlyFee,
} from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { readWorkbook } from "../../src/platform/spreadsheet";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M2 phase 9 (plan row 9): closing and reopening a month (ADR-025) and
 * corrections of approved statements (journeys 6 and 7).
 */
describeWithDb("billing close, reopen and corrections", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  const deps = { periodLock: { isLockedFrom }, now: () => new Date("2026-12-02T09:00:00Z") };

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  const profile = {
    legalName: "SRL „Test Lift”",
    idno: "1003600000001",
    vatCode: "0300001",
    officeAddress: "mun. Chișinău, str. Test 1",
    legalAddress: "mun. Chișinău, str. Test 2",
    phone: "022 00-00-00",
    email: "office@example.test",
    website: "example.test",
    signerName: "Test S.",
  };

  async function contractWith(
    feesBani: number[],
    opts: { type?: "residential" | "commercial"; locale?: "ro" | "ru"; number?: string } = {},
  ) {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: `Asociația ${newId().slice(-8)}`,
      legalAddress: "str. Ismail 5, Chișinău",
      documentLocale: opts.locale ?? "ro",
    });
    const { id: buildingId } = await createBuilding(db, accountant, {
      clientId,
      type: opts.type ?? "residential",
      addressLine: "str. Ismail 5",
    });
    const { id: contractId } = await createContract(
      db,
      accountant,
      {
        clientId,
        number: opts.number ?? `C-${newId().slice(-10)}`,
        signedOn: "2025-12-20",
        validFrom: "2026-01-01",
        idleFeePolicy: "pro_rata_calendar_days",
      },
      deps,
    );
    const elevators: string[] = [];
    const units: string[] = [];
    for (const fee of feesBani) {
      const { id: elevatorId } = await createElevator(db, accountant, { buildingId });
      const { id: unitId } = await attachElevatorToContract(
        db,
        accountant,
        { contractId, elevatorId, coverageFrom: "2026-01-01" },
        deps,
      );
      if (fee > 0) {
        await setMonthlyFee(
          db,
          accountant,
          { contractUnitId: unitId, fromMonth: "2026-01", monthlyFeeBani: fee },
          deps,
        );
      }
      elevators.push(elevatorId);
      units.push(unitId);
    }
    return { clientId, contractId, elevators, units };
  }

  async function statementOf(contractId: string, month: string) {
    const { rows } = await db.execute<{
      id: string;
      number: string | null;
      live_version_id: string | null;
      inputs_stale: boolean;
      total_bani: string;
    }>(sql`
      SELECT id, number, live_version_id, inputs_stale, total_bani::text FROM billing.statement
       WHERE contract_id = ${contractId} AND period_month = ${`${month}-01`}::date`);
    return rows[0]!;
  }

  /** Stands in for e-Factura (phase 10): approves the invoices and marks everything exported. */
  async function markSent(month: string) {
    await db.execute(sql`
      UPDATE billing.statement_version v SET status = 'exported'
        FROM billing.statement s
       WHERE s.id = v.statement_id AND s.period_month = ${`${month}-01`}::date
         AND v.status = 'approved'`);
    await db.execute(sql`
      UPDATE billing.invoice SET status = 'approved'
       WHERE period_month = ${`${month}-01`}::date AND status = 'draft'`);
    await db.execute(sql`
      UPDATE billing.invoice SET status = 'exported'
       WHERE period_month = ${`${month}-01`}::date AND status = 'approved'`);
  }

  async function periodRow(month: string) {
    const { rows } = await db.execute<{ status: string; reopen_count: number }>(sql`
      SELECT status, reopen_count FROM billing.billing_period WHERE month = ${`${month}-01`}::date`);
    return rows[0];
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    accountant = actor(
      await createUser(db, { role: "accounting" }),
      "accounting",
      PERMISSION_CODES,
    );
    await saveCompanyProfile(db, accountant, profile, deps);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("closes only a month whose statements and invoices were all sent", async () => {
    const a = await contractWith([150_000]);
    await expect(closePeriod(db, accountant, { month: "2026-02" })).rejects.toMatchObject({
      code: "not_found",
    });
    await generatePeriod(db, accountant, { month: "2026-02" }, deps);
    await expect(closePeriod(db, accountant, { month: "2026-02" })).rejects.toMatchObject({
      code: "period_not_closable",
    });
    expect(await getCloseBlockers(db, accountant, { month: "2026-02" })).toMatchObject({
      drafts: 1,
    });
    await approveStatements(db, accountant, { month: "2026-02" }, deps);
    expect(await getCloseBlockers(db, accountant, { month: "2026-02" })).toEqual({
      drafts: 0,
      flagged: 0,
      notSent: 1,
      draftInvoices: 1,
      invoicesNotSent: 0,
      notBilled: [],
      undecided: [],
      openEdits: 0,
    });
    await expect(closePeriod(db, accountant, { month: "2026-02" })).rejects.toMatchObject({
      code: "period_not_closable",
    });

    await markSent("2026-02");
    const reader = actor(accountant.userId, "viewer", ["billing.read"]);
    await expect(closePeriod(db, reader, { month: "2026-02" })).rejects.toMatchObject({
      code: "forbidden",
    });
    await closePeriod(db, accountant, { month: "2026-02" }, deps);
    expect(await periodRow("2026-02")).toMatchObject({ status: "closed" });
    await expect(closePeriod(db, accountant, { month: "2026-02" })).rejects.toMatchObject({
      code: "already_closed",
    });

    // Journey 7: everything that would change February is refused.
    await expect(
      setMonthlyFee(
        db,
        accountant,
        { contractUnitId: a.units[0]!, fromMonth: "2026-02", monthlyFeeBani: 1 },
        deps,
      ),
    ).rejects.toMatchObject({ code: "period_locked" });
    await expect(
      approveStatements(db, accountant, { month: "2026-02" }, deps),
    ).rejects.toMatchObject({ code: "period_locked" });
    const s = await statementOf(a.contractId, "2026-02");
    await expect(
      createCorrection(db, accountant, { statementId: s.id, reason: "late idle report" }),
    ).rejects.toMatchObject({ code: "period_locked" });

    const { rows: audit } = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = '2026-02-01' ORDER BY occurred_at`);
    expect(audit.map((r) => r.action)).toContain("billing.period.close");
    const { rows: events } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM platform.outbox WHERE event_type = 'billing.period.closed.v1'`);
    expect(events[0]!.n).toBe(1);
  });

  it("reopens a closed month with a reason and lets a correction through (journey 6)", async () => {
    await expect(
      reopenPeriod(db, accountant, { month: "2026-02", reason: "" }),
    ).rejects.toBeTruthy();
    const viewer = actor(accountant.userId, "accounting", ["billing.read", "billing.period.close"]);
    await expect(
      reopenPeriod(db, viewer, { month: "2026-02", reason: "client called" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await reopenPeriod(db, accountant, { month: "2026-02", reason: "client called" });
    expect(await periodRow("2026-02")).toMatchObject({ status: "review", reopen_count: 1 });
    await expect(
      reopenPeriod(db, accountant, { month: "2026-02", reason: "again" }),
    ).rejects.toMatchObject({ code: "not_closed" });
    const { rows: audit } = await db.execute<{ reason: string }>(sql`
      SELECT reason FROM audit.audit_log
       WHERE action = 'billing.period.reopen' AND entity_id = '2026-02-01'`);
    expect(audit[0]!.reason).toBe("client called");

    // The fee for February changes after the fact; the live statement keeps its total.
    const { rows: units } = await db.execute<{ id: string; contract_id: string }>(sql`
      SELECT cu.id, cu.contract_id FROM register.contract_unit cu
        JOIN billing.statement s ON s.contract_id = cu.contract_id
       WHERE s.period_month = '2026-02-01' LIMIT 1`);
    const unit = units[0]!;
    await setMonthlyFee(
      db,
      accountant,
      { contractUnitId: unit.id, fromMonth: "2026-02", monthlyFeeBani: 120_000 },
      deps,
    );
    const before = await statementOf(unit.contract_id, "2026-02");
    expect(before.total_bani).toBe("150000");

    const noCorrect = actor(accountant.userId, "accounting", ["billing.statement.generate"]);
    await expect(
      createCorrection(db, noCorrect, { statementId: before.id, reason: "fee lowered" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    const corr = await createCorrection(
      db,
      accountant,
      { statementId: before.id, reason: "fee lowered" },
      deps,
    );
    expect(corr.versionNo).toBe(2);
    await expect(
      createCorrection(db, accountant, { statementId: before.id, reason: "fee lowered" }),
    ).rejects.toMatchObject({ code: "draft_exists" });

    // Generation leaves the correction a correction.
    await generatePeriod(db, accountant, { month: "2026-02" }, deps);
    const { rows: drafts } = await db.execute<{
      corrects_version_id: string;
      correction_reason: string;
      total_bani: string;
    }>(sql`
      SELECT corrects_version_id, correction_reason, total_bani::text
        FROM billing.statement_version WHERE id = ${corr.versionId}`);
    expect(drafts[0]).toEqual({
      corrects_version_id: before.live_version_id,
      correction_reason: "fee lowered",
      total_bani: "120000",
    });

    const result = await approveStatements(db, accountant, { month: "2026-02" }, deps);
    expect(result.refused).toEqual([]);
    expect(result.approved).toEqual([
      { statementId: before.id, number: before.number, versionId: corr.versionId },
    ]);
    const after = await statementOf(unit.contract_id, "2026-02");
    expect(after).toMatchObject({
      number: before.number,
      live_version_id: corr.versionId,
      total_bani: "120000",
      inputs_stale: false,
    });
    const { rows: versions } = await db.execute<{ version_no: number; status: string }>(sql`
      SELECT version_no, status FROM billing.statement_version
       WHERE statement_id = ${before.id} ORDER BY version_no`);
    expect(versions).toEqual([
      { version_no: 1, status: "superseded" },
      { version_no: 2, status: "approved" },
    ]);
    // The client's invoice gets a new draft version that supersedes the sent one.
    const { rows: invoices } = await db.execute<{
      version_no: number;
      status: string;
      total: string;
    }>(sql`
      SELECT version_no, status, total_bani::text AS total FROM billing.invoice
       WHERE period_month = '2026-02-01' ORDER BY version_no`);
    expect(invoices).toEqual([
      { version_no: 1, status: "exported", total: "150000" },
      { version_no: 2, status: "draft", total: "120000" },
    ]);
  });

  it("refuses a correction of a statement that was never approved", async () => {
    const c = await contractWith([80_000]);
    await generatePeriod(db, accountant, { month: "2026-04" }, deps);
    const s = await statementOf(c.contractId, "2026-04");
    await expect(
      createCorrection(db, accountant, { statementId: s.id, reason: "typo fix" }),
    ).rejects.toMatchObject({ code: "not_approved" });
    await expect(
      createCorrection(db, accountant, { statementId: newId(), reason: "typo fix" }),
    ).rejects.toMatchObject({ code: "not_found" });
    // A version e-Factura rejected keeps the month open until it is corrected.
    await approveStatements(db, accountant, { month: "2026-04" }, deps);
    await db.execute(sql`
      UPDATE billing.statement_version SET status = 'uploaded'
       WHERE statement_id = ${s.id} AND status = 'approved'`);
    await db.execute(sql`
      UPDATE billing.statement_version SET status = 'rejected'
       WHERE statement_id = ${s.id} AND status = 'uploaded'`);
    await markSent("2026-04");
    expect(await getCloseBlockers(db, accountant, { month: "2026-04" })).toMatchObject({
      notSent: 1,
    });
    await expect(closePeriod(db, accountant, { month: "2026-05" })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("adds and removes manual lines as engine inputs, with a reason and a VAT rule", async () => {
    const m = await contractWith([100_000], { type: "commercial" });
    const other = await contractWith([50_000]);
    await generatePeriod(db, accountant, { month: "2026-06" }, deps);
    const s = await statementOf(m.contractId, "2026-06");
    const line = {
      statementId: s.id,
      elevatorId: m.elevators[0]!,
      description: "Night call-out",
      quantity: "2",
      unit: "h",
      unitPriceBani: 25_000,
      reason: "client asked for it",
    };

    const noManual = actor(accountant.userId, "accounting", ["billing.statement.generate"]);
    await expect(addManualCharge(db, noManual, line)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(
      addManualCharge(db, accountant, { ...line, elevatorId: other.elevators[0]! }),
    ).rejects.toMatchObject({ code: "elevator_not_on_contract" });
    await expect(addManualCharge(db, accountant, { ...line, reason: "x" })).rejects.toBeTruthy();
    await expect(
      addManualCharge(db, accountant, { ...line, quantity: "999999999", unitPriceBani: 99_999 }),
    ).rejects.toBeTruthy();

    const { chargeId } = await addManualCharge(db, accountant, line, deps);
    const { rows: flags } = await db.execute<{ needs_regeneration: boolean }>(sql`
      SELECT needs_regeneration FROM billing.statement WHERE id = ${s.id}`);
    expect(flags[0]!.needs_regeneration).toBe(true);

    // Without a VAT rule for manual lines the draft can't be approved.
    await generatePeriod(db, accountant, { month: "2026-06" }, deps);
    const first = await approveStatements(
      db,
      accountant,
      { month: "2026-06", statementIds: [s.id] },
      deps,
    );
    expect(first.refused).toEqual([{ statementId: s.id, reason: "blocking_warning" }]);

    await createVatRule(db, accountant, {
      buildingType: "commercial",
      lineKind: "manual",
      treatment: "standard",
      rateBp: 2000,
      legalBasis: "Cota standard TVA 20% conform art.96 lit.a) CF RM",
      effectiveFrom: "2026-01-01",
    });
    // Other statements keep their hash: a manual rule reaches only statements with manual lines.
    const before = await generatePeriod(db, accountant, { month: "2026-06" }, deps);
    expect(before.regenerated).toBe(1);
    const second = await approveStatements(
      db,
      accountant,
      { month: "2026-06", statementIds: [s.id] },
      deps,
    );
    expect(second.refused).toEqual([]);
    // 1000.00 + 20 % VAT on the fee, plus 2 h x 250.00 + 20 % VAT.
    expect((await statementOf(m.contractId, "2026-06")).total_bani).toBe("180000");
    const { rows: lines } = await db.execute<{ kind: string; source_id: string; net: string }>(sql`
      SELECT li.kind, li.source_id, li.net_bani::text AS net FROM billing.statement_line li
        JOIN billing.statement s ON s.live_version_id = li.statement_version_id
       WHERE s.id = ${s.id} ORDER BY li.line_no`);
    expect(lines.at(-1)).toEqual({ kind: "manual", source_id: chargeId, net: "50000" });

    // Removing it after approval marks the statement stale; a correction drops it.
    await removeManualCharge(db, accountant, { chargeId, reason: "billed by mistake" }, deps);
    await expect(
      removeManualCharge(db, accountant, { chargeId, reason: "billed by mistake" }),
    ).rejects.toMatchObject({ code: "already_removed" });
    expect((await statementOf(m.contractId, "2026-06")).inputs_stale).toBe(true);
    await createCorrection(db, accountant, { statementId: s.id, reason: "manual line removed" });
    await approveStatements(db, accountant, { month: "2026-06", statementIds: [s.id] }, deps);
    expect(await statementOf(m.contractId, "2026-06")).toMatchObject({
      total_bani: "120000",
      inputs_stale: false,
    });
    const { rows: audit } = await db.execute<{ action: string; reason: string }>(sql`
      SELECT action, reason FROM audit.audit_log
       WHERE action LIKE 'billing.manual_charge.%' ORDER BY occurred_at`);
    expect(audit).toEqual([
      { action: "billing.manual_charge.add", reason: "client asked for it" },
      { action: "billing.manual_charge.remove", reason: "billed by mistake" },
    ]);
  });

  it("reproduces every stored version from its own input and spots a changed line (billing:reproduce)", async () => {
    // Runs last: the earlier tests left approved, superseded, corrected and manual-line versions.
    const all = await reproduceStatements(db, accountant, {}, { pageSize: 3 });
    expect(all.checked).toBeGreaterThan(5);
    expect(all.mismatches).toEqual([]);
    const june = await reproduceStatements(db, accountant, { month: "2026-06" });
    expect(june.checked).toBeGreaterThan(0);
    expect(june.checked).toBeLessThan(all.checked);

    const m = await contractWith([90_000]);
    await generatePeriod(db, accountant, { month: "2026-05" }, deps);
    const draft = await db.execute<{ id: string }>(sql`
      SELECT v.id FROM billing.statement_version v JOIN billing.statement s ON s.id = v.statement_id
       WHERE s.contract_id = ${m.contractId} AND v.status = 'draft'`);
    const versionId = draft.rows[0]!.id;
    // A draft's lines can still change; a changed line must show.
    await db.execute(sql`
      UPDATE billing.statement_line SET description = 'edited by hand'
       WHERE statement_version_id = ${versionId}`);
    const may = await reproduceStatements(db, accountant, { month: "2026-05" });
    expect(may.mismatches).toEqual([
      expect.objectContaining({ versionId, month: "2026-05", reason: "lines" }),
    ]);
    await expect(reproduceStatements(db, accountant, { month: "2026-13" })).rejects.toThrow();

    // The parallel-run export: one row per line of each statement's newest version.
    const header = ["client", "contract", "statement", "status", "version", "elevator"];
    const bytes = await exportPeriodComparisonXlsx(
      db,
      accountant,
      { month: "2026-05", sheet: "May", header, statuses: { draft: "Ciornă" }, kinds: {} },
      async (ids) => new Map(ids.map((id) => [id, `name of ${id}`])),
    );
    const rows: unknown[][] = [];
    for await (const sheet of readWorkbook(bytes, { maxRows: 100, maxColumns: 30 })) {
      for await (const row of sheet.rows) rows.push(row.cells);
    }
    expect(rows[0]).toEqual(header);
    const mine = rows.filter((r) => r[0] === `name of ${m.clientId}`);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toEqual(expect.arrayContaining(["Ciornă", 1, "edited by hand", 900, 900]));
    await expect(
      exportPeriodComparisonXlsx(
        db,
        actor(accountant.userId, "viewer", ["billing.read"]),
        { month: "2026-05", sheet: "x", header, statuses: {}, kinds: {} },
        async () => new Map(),
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("keeps numbers, closed months and VAT rules as the services leave them (migration 0029)", async () => {
    await expect(
      db.execute(sql`UPDATE billing.doc_sequence SET next_value = next_value - 1`),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/only moves forward/) } });

    await db.execute(sql`
      INSERT INTO billing.billing_period (month, status, closed_at, closed_by)
      VALUES ('2020-01-01', 'closed', now(), ${accountant.userId})`);
    await expect(
      db.execute(sql`
        UPDATE billing.billing_period SET status = 'review', closed_at = NULL, closed_by = NULL
         WHERE month = '2020-01-01'`),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/only through a reopen/) } });
    await db.execute(sql`
      UPDATE billing.billing_period SET status = 'review', closed_at = NULL, closed_by = NULL,
             reopen_count = reopen_count + 1
       WHERE month = '2020-01-01'`);

    await expect(
      db.execute(sql`UPDATE billing.vat_rule SET rate_bp = rate_bp + 1 WHERE rate_bp > 0`),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/only gets an end date/) } });
    await db.execute(sql`UPDATE billing.vat_rule SET legal_basis = legal_basis`);
  });
});
