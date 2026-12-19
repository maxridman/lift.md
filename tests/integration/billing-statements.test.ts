import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  generatePeriod,
  getPeriodChecklist,
  getStatement,
  isLockedFrom,
  listMonthStatements,
  listPeriods,
  refreshAfterChange,
  requestPeriodGeneration,
} from "../../src/modules/billing";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  describeContracts,
  setMonthlyFee,
} from "../../src/modules/register";
import { confirmIdlePeriod, recordIdlePeriod } from "../../src/modules/servicing";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M2 phase 6 (plan row 6): statements, versions and month generation.
 * Non-draft lines are immutable; one draft and one live version per
 * statement; the same inputs write nothing; a changed idle period flags and
 * regenerates only its own draft; 214 contracts generate in under 30 s.
 */
describeWithDb("billing statements", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  const deps = { periodLock: { isLockedFrom }, now: () => new Date("2026-09-02T09:00:00Z") };
  const worker = systemActor("worker:billing.refresh", ["billing.statement.generate"], {
    requestId: newId(),
  });

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  /** A client with one contract from 2026-01 and `n` elevators at `feeBani` each. */
  async function contractWith(
    n: number,
    feeBani: number,
    type: "residential" | "commercial" = "residential",
  ) {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: `Asociația ${newId().slice(-8)}`,
      legalAddress: "str. Ismail 5, Chișinău",
    });
    const { id: buildingId } = await createBuilding(db, accountant, {
      clientId,
      type,
      addressLine: "str. Ismail 5",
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
    const elevators: string[] = [];
    for (let i = 0; i < n; i++) {
      const { id: elevatorId } = await createElevator(db, accountant, { buildingId });
      const { id: unitId } = await attachElevatorToContract(
        db,
        accountant,
        { contractId, elevatorId, coverageFrom: "2026-01-01" },
        deps,
      );
      await setMonthlyFee(
        db,
        accountant,
        { contractUnitId: unitId, fromMonth: "2026-01", monthlyFeeBani: feeBani },
        deps,
      );
      elevators.push(elevatorId);
    }
    return { clientId, contractId, elevators };
  }

  async function versionsOf(contractId: string) {
    const { rows } = await db.execute<{
      id: string;
      status: string;
      version_no: number;
      total_bani: string;
      updated_at: string;
      needs_regeneration: boolean;
      inputs_stale: boolean;
      lines: number;
    }>(sql`
      SELECT v.id, v.status, v.version_no, v.total_bani::text AS total_bani, v.updated_at::text AS updated_at,
             s.needs_regeneration, s.inputs_stale,
             (SELECT count(*)::int FROM billing.statement_line l WHERE l.statement_version_id = v.id) AS lines
        FROM billing.statement s JOIN billing.statement_version v ON v.statement_id = s.id
       WHERE s.contract_id = ${contractId} ORDER BY v.version_no`);
    return rows;
  }

  async function approve(versionId: string) {
    await db.execute(sql`
      UPDATE billing.statement_version
         SET status = 'approved', issue_date = '2026-08-31', due_date = '2026-09-15',
             approved_by = ${accountant.userId}, approved_at = now()
       WHERE id = ${versionId}`);
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    accountant = actor(
      await createUser(db, { role: "accounting" }),
      "accounting",
      PERMISSION_CODES,
    );
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("creates one draft per contract with its lines, then writes nothing for the same inputs", async () => {
    const a = await contractWith(2, 150_000);
    const b = await contractWith(1, 90_000, "commercial");
    const first = await generatePeriod(db, accountant, { month: "2026-02" }, deps);
    expect(first).toMatchObject({ created: 2, regenerated: 0, unchanged: 0, failed: [] });

    const [va] = await versionsOf(a.contractId);
    expect(va).toMatchObject({ status: "draft", version_no: 1, total_bani: "300000", lines: 2 });
    const [vb] = await versionsOf(b.contractId);
    // Commercial: 900.00 + 20 % VAT.
    expect(vb).toMatchObject({ total_bani: "108000", lines: 1 });

    const second = await generatePeriod(
      db,
      accountant,
      { month: "2026-02" },
      { now: () => new Date("2026-09-03T09:00:00Z") },
    );
    expect(second).toMatchObject({ created: 0, regenerated: 0, unchanged: 2 });
    const [again] = await versionsOf(a.contractId);
    expect(again!.updated_at).toEqual(va!.updated_at);

    const { rows } = await db.execute<{ status: string; n: number }>(sql`
      SELECT p.status, (SELECT count(*)::int FROM audit.audit_log WHERE action = 'billing.period.generate') AS n
        FROM billing.billing_period p WHERE p.month = '2026-02-01'`);
    expect(rows[0]).toEqual({ status: "review", n: 2 });
  });

  it("flags and regenerates only the draft whose idle period changed", async () => {
    const a = await contractWith(1, 310_000);
    const b = await contractWith(1, 310_000);
    await generatePeriod(db, accountant, { month: "2026-03" }, deps);
    const [beforeB] = await versionsOf(b.contractId);

    const { id: idle } = await recordIdlePeriod(
      db,
      accountant,
      { elevatorId: a.elevators[0]!, from: "2026-03-11", until: "2026-03-21", reason: "breakdown" },
      deps,
    );
    await confirmIdlePeriod(db, accountant, { idlePeriodId: idle }, deps);
    const { flagged } = await refreshAfterChange(db, worker, {
      elevatorId: a.elevators[0]!,
      fromMonth: "2026-03-11",
    });
    expect(flagged).toBe(1);
    expect((await versionsOf(a.contractId))[0]).toMatchObject({ needs_regeneration: true });
    expect((await versionsOf(b.contractId))[0]).toMatchObject({ needs_regeneration: false });

    const result = await generatePeriod(
      db,
      accountant,
      { month: "2026-03" },
      { now: () => new Date("2026-09-03T09:00:00Z") },
    );
    expect(result.regenerated).toBe(1);
    // 3100.00 for 31 days, 10 idle: 21/31 of it.
    expect((await versionsOf(a.contractId))[0]).toMatchObject({
      status: "draft",
      version_no: 1,
      total_bani: "210000",
      needs_regeneration: false,
      lines: 1,
    });
    expect((await versionsOf(b.contractId))[0]!.updated_at).toEqual(beforeB!.updated_at);
  });

  it("bills an Out of Service stop and leaves Broken days out (CRM revision 2 PR D)", async () => {
    const broken = await contractWith(1, 310_000);
    const outOfService = await contractWith(1, 310_000);
    for (const [c, reason] of [
      [broken, "breakdown"],
      [outOfService, "power_outage"],
    ] as const) {
      const { id } = await recordIdlePeriod(
        db,
        accountant,
        { elevatorId: c.elevators[0]!, from: "2026-01-11", until: "2026-01-21", reason },
        deps,
      );
      await confirmIdlePeriod(db, accountant, { idlePeriodId: id }, deps);
    }
    await generatePeriod(db, accountant, { month: "2026-01" }, deps);
    // 3100.00 for 31 days: Broken loses its 10 days, Out of Service is billed in full.
    expect((await versionsOf(broken.contractId))[0]).toMatchObject({ total_bani: "210000" });
    expect((await versionsOf(outOfService.contractId))[0]).toMatchObject({ total_bani: "310000" });
  });

  it("never recomputes an approved version: a change only marks the statement stale", async () => {
    const a = await contractWith(1, 200_000);
    await generatePeriod(db, accountant, { month: "2026-04" }, deps);
    const [draft] = await versionsOf(a.contractId);
    await approve(draft!.id);

    const { rows: unit } = await db.execute<{ id: string }>(
      sql`SELECT id FROM register.contract_unit WHERE contract_id = ${a.contractId}`,
    );
    await setMonthlyFee(
      db,
      accountant,
      { contractUnitId: unit[0]!.id, fromMonth: "2026-04", monthlyFeeBani: 250_000 },
      deps,
    );
    expect(
      await refreshAfterChange(db, worker, { contractId: a.contractId, fromMonth: "2026-04-01" }),
    ).toEqual({ flagged: 1 });
    // Accounting hears about it in the app (M2 phase 9).
    const { rows: notes } = await db.execute<{ user_id: string; data: unknown }>(sql`
      SELECT user_id, data FROM notifications.notification
       WHERE template = 'billing.statements.stale'`);
    expect(notes).toContainEqual({
      user_id: accountant.userId,
      data: { month: "2026-04", count: 1 },
    });
    const result = await generatePeriod(db, accountant, { month: "2026-04" }, deps);
    expect(result.stale).toBe(1);
    const versions = await versionsOf(a.contractId);
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({
      status: "approved",
      total_bani: "200000",
      inputs_stale: true,
    });
  });

  it("keeps non-draft versions and their lines immutable, and follows the state machine", async () => {
    const a = await contractWith(1, 100_000);
    await generatePeriod(db, accountant, { month: "2026-05" }, deps);
    const [draft] = await versionsOf(a.contractId);
    const v = draft!.id;
    // A version can't skip approval, nor be approved with totals its lines don't add up to.
    await expect(
      db.execute(sql`UPDATE billing.statement_version SET status = 'signed' WHERE id = ${v}`),
    ).rejects.toThrow();
    await expect(
      db.execute(sql`
        UPDATE billing.statement_version
           SET status = 'approved', issue_date = '2026-08-31', due_date = '2026-09-15',
               approved_by = ${accountant.userId}, approved_at = now(), net_bani = 1, total_bani = 1
         WHERE id = ${v}`),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/differ from its lines/) } });
    const { rows: st } = await db.execute<{ id: string }>(
      sql`SELECT statement_id AS id FROM billing.statement_version WHERE id = ${v}`,
    );
    const statementId = st[0]!.id;
    // A draft can't be the live version.
    await expect(
      db.execute(
        sql`UPDATE billing.statement SET live_version_id = ${v} WHERE id = ${statementId}`,
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/live version/) } });
    await approve(v);
    await db.execute(sql`
      UPDATE billing.statement SET live_version_id = ${v}, number = 'SW-2026-00001',
             issue_date = '2026-08-31', due_date = '2026-09-15',
             total_bani = (SELECT total_bani FROM billing.statement_version WHERE id = ${v})
       WHERE id = ${statementId}`);
    // Once live, a statement keeps a live version (M2 phase 12, migration 0029).
    await expect(
      db.execute(
        sql`UPDATE billing.statement SET live_version_id = NULL WHERE id = ${statementId}`,
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/keeps a live version/) } });
    await expect(
      db.execute(
        sql`UPDATE billing.statement SET number = 'SW-2026-00002' WHERE id = ${statementId}`,
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/assigned once/) } });
    await expect(
      db.execute(
        sql`UPDATE billing.statement SET period_month = '2026-06-01' WHERE id = ${statementId}`,
      ),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/identity/) } });
    for (const statement of [
      sql`UPDATE billing.statement_line SET net_bani = 1, total_bani = 1 WHERE statement_version_id = ${v}`,
      sql`DELETE FROM billing.statement_line WHERE statement_version_id = ${v}`,
      sql`INSERT INTO billing.statement_line (id, statement_version_id, line_no, kind, description,
            quantity, unit, unit_price_bani, net_bani, vat_rate_bp, vat_bani, total_bani, calculation)
          VALUES (${newId()}, ${v}, 9, 'manual', 'x', 1, 'buc', 1, 1, 0, 0, 1, '{}')`,
      sql`UPDATE billing.statement_version SET total_bani = 1, net_bani = 1 WHERE id = ${v}`,
      sql`UPDATE billing.statement_version SET status = 'draft' WHERE id = ${v}`,
      sql`DELETE FROM billing.statement_version WHERE id = ${v}`,
    ]) {
      await expect(db.execute(statement)).rejects.toThrow();
    }
    // Allowed: the next lawful step.
    await db.execute(sql`UPDATE billing.statement_version SET status = 'uploaded' WHERE id = ${v}`);
    const { rows } = await db.execute<{ ok: boolean }>(sql`
      SELECT has_table_privilege('lift_app', 'billing.statement_version', 'DELETE')
          OR has_table_privilege('lift_app', 'billing.statement', 'DELETE') AS ok`);
    expect(rows[0]!.ok).toBe(false);
  });

  it("allows one draft and one live version per statement", async () => {
    const a = await contractWith(1, 100_000);
    await generatePeriod(db, accountant, { month: "2026-06" }, deps);
    const [draft] = await versionsOf(a.contractId);
    const { rows } = await db.execute<{ statement_id: string }>(
      sql`SELECT statement_id FROM billing.statement_version WHERE id = ${draft!.id}`,
    );
    const insert = (no: number) =>
      db.execute(sql`
        INSERT INTO billing.statement_version (id, statement_id, version_no, net_bani, vat_bani,
          total_bani, inputs_hash, engine_version, snapshot, created_by, updated_by)
        VALUES (${newId()}, ${rows[0]!.statement_id}, ${no}, 0, 0, 0, repeat('0', 64), 'x', '{}',
          ${accountant.userId}, ${accountant.userId})`);
    await expect(insert(2)).rejects.toThrow();
    await approve(draft!.id);
    await insert(2);
    const [, second] = await versionsOf(a.contractId);
    await expect(approve(second!.id)).rejects.toThrow();
  });

  it("links an invoice only to live versions of its client and month, while it is a draft", async () => {
    const a = await contractWith(1, 100_000);
    const b = await contractWith(1, 100_000);
    await generatePeriod(db, accountant, { month: "2026-11" }, deps);
    const [va] = await versionsOf(a.contractId);
    const [vb] = await versionsOf(b.contractId);
    const invoiceId = newId();
    await db.execute(sql`
      INSERT INTO billing.invoice (id, client_id, period_month, version_no, net_bani, vat_bani,
        total_bani, created_by, updated_by)
      VALUES (${invoiceId}, ${a.clientId}, '2026-11-01', 1, 100000, 0, 100000,
        ${accountant.userId}, ${accountant.userId})`);
    const link = (versionId: string) =>
      db.execute(sql`INSERT INTO billing.invoice_statement (invoice_id, statement_version_id)
                     VALUES (${invoiceId}, ${versionId})`);
    await expect(link(va!.id)).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/live versions/) },
    }); // still a draft
    await approve(va!.id);
    await approve(vb!.id);
    await expect(link(vb!.id)).rejects.toMatchObject({
      cause: { message: expect.stringMatching(/live versions/) },
    }); // another client
    await link(va!.id);
    await db.execute(sql`UPDATE billing.invoice SET status = 'cancelled' WHERE id = ${invoiceId}`);
    await expect(
      db.execute(sql`DELETE FROM billing.invoice_statement WHERE invoice_id = ${invoiceId}`),
    ).rejects.toMatchObject({ cause: { message: expect.stringMatching(/non-draft invoice/) } });
  });

  it("refuses a closed month, a caller without the permission and a worker without a user", async () => {
    const reader = actor(await createUser(db, { role: "technician" }), "technician", [
      "servicing.read",
      "billing.read",
    ]);
    await expect(generatePeriod(db, reader, { month: "2026-07" }, deps)).rejects.toMatchObject({
      code: "forbidden",
    });
    await expect(generatePeriod(db, worker, { month: "2026-07" }, deps)).rejects.toMatchObject({
      code: "forbidden",
    });
    await db.execute(sql`
      INSERT INTO billing.billing_period (month, status, closed_at, closed_by)
      VALUES ('2025-11-01', 'closed', now(), ${accountant.userId})`);
    await expect(generatePeriod(db, accountant, { month: "2025-11" }, deps)).rejects.toMatchObject({
      code: "period_locked",
    });
    await expect(
      requestPeriodGeneration(db, accountant, { month: "2025-11" }),
    ).rejects.toMatchObject({ code: "period_locked" });
    const { eventId } = await requestPeriodGeneration(db, accountant, { month: "2026-07" });
    const { rows } = await db.execute<{ payload: { month: string; userId: string } }>(
      sql`SELECT payload FROM platform.outbox WHERE event_id = ${eventId}`,
    );
    expect(rows[0]!.payload).toEqual({ month: "2026-07", userId: accountant.userId });
  });

  it("reports the month checklist", async () => {
    const a = await contractWith(1, 100_000);
    await recordIdlePeriod(
      db,
      accountant,
      { elevatorId: a.elevators[0]!, from: "2026-08-03", until: "2026-08-05", reason: "other" },
      deps,
    );
    await generatePeriod(db, accountant, { month: "2026-08" }, deps);
    const list = await getPeriodChecklist(db, accountant, { month: "2026-08" });
    expect(list).toMatchObject({
      status: "review",
      servicing: { reportedIdle: 1 },
      statements: { needsRegeneration: 0, noVatRule: 0 },
      ready: false,
    });
    expect(list.statements.drafts).toBeGreaterThan(0);
  });

  it("keeps the month total after approval: each statement counted once at its newest version", async () => {
    const a = await contractWith(1, 120_000);
    await contractWith(1, 80_000);
    await generatePeriod(db, accountant, { month: "2026-12" }, deps);
    const before = await getPeriodChecklist(db, accountant, { month: "2026-12" });
    const [draftA] = await versionsOf(a.contractId);
    await approve(draftA!.id);
    const after = await getPeriodChecklist(db, accountant, { month: "2026-12" });
    expect(after.statements.live).toBeGreaterThan(0);
    // The draft-only sum drops, the month total does not.
    expect(after.statements.draftTotalBani).toBeLessThan(before.statements.draftTotalBani);
    expect(after.statements.monthTotalBani).toBe(before.statements.monthTotalBani);
    expect(before.statements.monthTotalBani).toBeGreaterThanOrEqual(200_000n);
  });

  it("reads months, the review rows with last month's total, and one statement", async () => {
    const a = await contractWith(2, 120_000);
    await generatePeriod(db, accountant, { month: "2026-06" }, deps);
    await setMonthlyFee(
      db,
      accountant,
      {
        contractUnitId: (
          await db.execute<{ id: string }>(sql`
            SELECT id FROM register.contract_unit WHERE elevator_id = ${a.elevators[0]!}`)
        ).rows[0]!.id,
        fromMonth: "2026-07",
        monthlyFeeBani: 150_000,
      },
      deps,
    );
    await generatePeriod(db, accountant, { month: "2026-07" }, deps);

    const periods = await listPeriods(db, accountant);
    const july = periods.find((p) => p.month === "2026-07");
    expect(july).toMatchObject({ status: "review", live: 0, flagged: 0 });
    expect(july!.drafts).toBeGreaterThan(0);
    expect(new Date(july!.generatedAt!).toString()).not.toBe("Invalid Date");
    expect(periods.map((p) => p.month)).toEqual([...periods.map((p) => p.month)].sort().reverse());
    // Months never generated are listed up to the current one (CRM revision 2 PR F).
    const upToNow = await listPeriods(db, accountant, deps);
    expect(upToNow.find((p) => p.month === "2026-09")).toMatchObject({
      status: "not_generated",
      statements: 0,
    });

    const rows = await listMonthStatements(db, accountant, { month: "2026-07" });
    const mine = rows.find((r) => r.contractId === a.contractId)!;
    expect(mine).toMatchObject({
      status: "draft",
      versionNo: 1,
      elevators: 2,
      totalBani: 270_000n,
      previousTotalBani: 240_000n,
      warnings: [],
    });

    const detail = await getStatement(db, accountant, { statementId: mine.id });
    expect(detail).toMatchObject({ month: "2026-07", current: { totalBani: 270_000n } });
    expect(detail.lines).toHaveLength(2);
    expect(detail.lines[0]).toMatchObject({
      kind: "service_fee",
      idleDays: 0,
      billableDays: 31,
      daysInMonth: 31,
    });
    expect(detail.lines.every((l) => l.elevatorCode)).toBe(true);

    const labels = await describeContracts(db, accountant, { ids: [a.contractId] });
    expect(labels).toEqual([expect.objectContaining({ id: a.contractId, clientId: a.clientId })]);

    await expect(getStatement(db, accountant, { statementId: "nope" })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(getStatement(db, accountant, { statementId: newId() })).rejects.toMatchObject({
      code: "not_found",
    });
    const outsider = actor(accountant.userId, "technician", ["register.read"]);
    await expect(listPeriods(db, outsider)).rejects.toMatchObject({ code: "forbidden" });
    await expect(listMonthStatements(db, outsider, { month: "2026-07" })).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("generates only the ticked contracts and shows what stopped days took off (CRM revision 1)", async () => {
    const a = await contractWith(1, 150_000);
    const b = await contractWith(1, 150_000);
    const { id: idle } = await recordIdlePeriod(
      db,
      accountant,
      { elevatorId: a.elevators[0]!, from: "2026-09-11", until: "2026-09-17", reason: "breakdown" },
      deps,
    );
    await confirmIdlePeriod(db, accountant, { idlePeriodId: idle }, deps);

    const first = await generatePeriod(
      db,
      accountant,
      { month: "2026-09", contractIds: [a.contractId] },
      deps,
    );
    expect(first).toMatchObject({ created: 1, cancelled: 0 });
    expect(await versionsOf(b.contractId)).toHaveLength(0);

    // 1,500.00 lei in a 30-day month, 6 days stopped: 1,500.00 / 30 x 6 = 300.00 off.
    const rows = await listMonthStatements(db, accountant, { month: "2026-09" });
    expect(rows.find((r) => r.contractId === a.contractId)).toMatchObject({
      idleDays: 6,
      idleDeductionBani: 30_000n,
      totalBani: 120_000n,
    });

    const second = await generatePeriod(
      db,
      accountant,
      { month: "2026-09", contractIds: [b.contractId] },
      deps,
    );
    // a is not touched (not counted as unchanged, its draft stays), b is created.
    expect(second).toMatchObject({ created: 1, unchanged: 0, cancelled: 0 });
    const after = await listMonthStatements(db, accountant, { month: "2026-09" });
    expect(after.find((r) => r.contractId === b.contractId)).toMatchObject({
      idleDays: 0,
      idleDeductionBani: 0n,
      totalBani: 150_000n,
    });
    expect(after.find((r) => r.contractId === a.contractId)).toMatchObject({ totalBani: 120_000n });
    await expect(
      generatePeriod(db, accountant, { month: "2026-09", contractIds: [] }, deps),
    ).rejects.toThrow(/>=1 items/);
  });

  it("generates 214 contracts with 630 elevators in under 30 seconds", async () => {
    // Bulk register rows by SQL; the services are covered above.
    const by = accountant.userId;
    await db.transaction(async (tx) => {
      await tx.execute(sql`
        CREATE TEMP TABLE bulk ON COMMIT DROP AS
        SELECT g, gen_random_uuid() AS client_id, gen_random_uuid() AS building_id,
               gen_random_uuid() AS contract_id FROM generate_series(1, 214) g`);
      await tx.execute(sql`
        INSERT INTO register.client (id, legal_name, legal_address, created_by, updated_by)
        SELECT client_id, 'Bulk ' || g, 'str. Test ' || g, ${by}, ${by} FROM bulk`);
      await tx.execute(sql`
        INSERT INTO register.building (id, client_id, type, address_line, created_by, updated_by)
        SELECT building_id, client_id, 'residential', 'str. Test', ${by}, ${by} FROM bulk`);
      await tx.execute(sql`
        INSERT INTO register.contract (id, client_id, number, signed_on, validity, created_by, updated_by)
        SELECT contract_id, client_id, 'BULK-' || g, '2025-12-01', '[2026-01-01,)', ${by}, ${by} FROM bulk`);
      await tx.execute(sql`
        CREATE TEMP TABLE bulk_e ON COMMIT DROP AS
        SELECT gen_random_uuid() AS elevator_id, gen_random_uuid() AS unit_id, b.building_id,
               b.contract_id, row_number() OVER () AS n
          FROM bulk b CROSS JOIN generate_series(1, 3) LIMIT 630`);
      await tx.execute(sql`
        INSERT INTO register.elevator (id, building_id, internal_code, created_by, updated_by)
        SELECT elevator_id, building_id, 'BO ' || (900000 + n) || ' P 1', ${by}, ${by} FROM bulk_e`);
      await tx.execute(sql`
        INSERT INTO register.contract_unit (id, contract_id, elevator_id, coverage)
        SELECT unit_id, contract_id, elevator_id, '[2026-01-01,)' FROM bulk_e`);
      await tx.execute(sql`
        INSERT INTO register.fee_version (id, contract_unit_id, effective, monthly_fee_bani, created_by)
        SELECT gen_random_uuid(), unit_id, '[2026-01-01,)', 150000, ${by} FROM bulk_e`);
    });

    const started = performance.now();
    const result = await generatePeriod(db, accountant, { month: "2026-10" }, deps);
    const seconds = (performance.now() - started) / 1000;
    expect(result.created).toBeGreaterThanOrEqual(214);
    expect(result.failed).toEqual([]);
    expect(seconds).toBeLessThan(30);
    const again = performance.now();
    const second = await generatePeriod(db, accountant, { month: "2026-10" }, deps);
    expect(second.created + second.regenerated).toBe(0);
    expect((performance.now() - again) / 1000).toBeLessThan(30);
  }, 120_000);
});
