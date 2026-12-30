import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { ZodError } from "zod";

import { createVatRule, isLockedFrom, listVatRules } from "../../src/modules/billing";
import {
  attachElevatorToContract,
  cancelContractUnitEntry,
  endCoverage,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  setMonthlyFee,
  setMonthlyFeeSchema,
} from "../../src/modules/register";
import { createActionRunner } from "../../src/platform/action";
import { createLogger } from "../../src/platform/logger/logger";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M2 phase 1 (plan row 1): VAT rules as dated data with the seeded service
 * fee rules, the period lock (ADR-025) refusing fee changes in a closed
 * month, and VAT rules that can't reach back into one.
 */
describeWithDb("billing foundation", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  let reader: UserActor;
  const periodLock = { isLockedFrom };
  const lockedFrom = (day: string) => db.transaction((tx) => isLockedFrom(tx, day));

  function actor(userId: string, permissions: readonly PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "accounting",
      permissions: new Set(permissions),
      requestId: newId(),
    };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    accountant = actor(await createUser(db, { role: "accounting" }), PERMISSION_CODES);
    reader = actor(await createUser(db, { role: "technician" }), ["billing.read"]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function closeMonth(month: string) {
    await db.execute(sql`
      INSERT INTO billing.billing_period (month, status, closed_at, closed_by)
      VALUES (${month}, 'closed', now(), ${accountant.userId})
      ON CONFLICT (month) DO UPDATE SET status = 'closed', closed_at = now(), closed_by = ${accountant.userId}`);
  }

  it("seeds the service fee rules: commercial 20 %, residential exempt with its legal basis", async () => {
    const rules = await listVatRules(db, reader);
    const fee = (type: string) =>
      rules.find(
        (r) => r.buildingType === type && r.lineKind === "service_fee" && r.until === null,
      );
    expect(fee("commercial")).toMatchObject({ treatment: "standard", rateBp: 2000 });
    expect(fee("residential")).toMatchObject({
      treatment: "exempt",
      rateBp: 0,
      legalBasis: "Fără TVA (conform p.16 art.103 din CF RM)",
    });
  });

  it("seeds 20 % VAT on spare parts in every building (ADR-122)", async () => {
    const parts = (await listVatRules(db, reader)).filter((r) => r.lineKind === "spare_part");
    expect(parts.map((r) => r.buildingType).sort()).toEqual(["commercial", "residential"]);
    for (const rule of parts) {
      expect(rule).toMatchObject({ treatment: "standard", rateBp: 2000, until: null });
    }
  });

  it("adds a dated rule that ends the current one, audited; overlaps and bad rates are refused", async () => {
    const { id } = await createVatRule(db, accountant, {
      buildingType: "commercial",
      lineKind: "spare_part",
      treatment: "standard",
      rateBp: 2000,
      legalBasis: "Cota standard TVA 20%",
      effectiveFrom: "2026-01-01",
    });
    await createVatRule(db, accountant, {
      buildingType: "commercial",
      lineKind: "spare_part",
      treatment: "reduced",
      rateBp: 800,
      legalBasis: "Cota redusă (test)",
      effectiveFrom: "2027-01-01",
    });
    const parts = (await listVatRules(db, reader)).filter(
      (r) => r.buildingType === "commercial" && r.lineKind === "spare_part",
    );
    expect(parts.map((r) => [r.from, r.until, r.rateBp])).toEqual([
      ["2020-01-01", "2025-12-31", 2000],
      ["2026-01-01", "2026-12-31", 2000],
      ["2027-01-01", null, 800],
    ]);
    // Starting before the current rule would overlap history.
    await expect(
      createVatRule(db, accountant, {
        buildingType: "commercial",
        lineKind: "spare_part",
        treatment: "standard",
        rateBp: 2000,
        legalBasis: "Cota standard",
        effectiveFrom: "2026-06-01",
      }),
    ).rejects.toMatchObject({ code: "vat_rule_overlap" });
    await expect(
      createVatRule(db, accountant, {
        buildingType: "residential",
        lineKind: "spare_part",
        treatment: "exempt",
        rateBp: 500,
        legalBasis: "x",
        effectiveFrom: "2026-01-01",
      }),
    ).rejects.toThrow(ZodError);
    const { rows } = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM audit.audit_log WHERE action = 'billing.vat_rule.create' AND entity_id = ${id}`,
    );
    expect(Number(rows[0]!.n)).toBe(1);
  });

  it("needs billing.vat_rule.write to add a rule and billing.read to list them", async () => {
    await expect(
      createVatRule(db, reader, {
        buildingType: "residential",
        lineKind: "manual",
        treatment: "exempt",
        rateBp: 0,
        legalBasis: "Fără TVA",
        effectiveFrom: "2026-01-01",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(listVatRules(db, actor(reader.userId, []))).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("reports a closed month as locked for changes from it or earlier, and refuses a VAT rule there", async () => {
    await closeMonth("2025-11-01");
    expect(await lockedFrom("2025-11-01")).toBe(true);
    // A change from an earlier open month would run into the closed one.
    expect(await lockedFrom("2025-10-15")).toBe(true);
    expect(await lockedFrom("2025-12-01")).toBe(false);
    await expect(
      createVatRule(db, accountant, {
        buildingType: "residential",
        lineKind: "manual",
        treatment: "exempt",
        rateBp: 0,
        legalBasis: "Fără TVA",
        effectiveFrom: "2025-11-15",
      }),
    ).rejects.toMatchObject({ code: "period_locked" });
  });

  it("refuses a fee change in a closed month and allows it in an open one (ADR-025)", async () => {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: "Asociația Lock 1",
      legalAddress: "str. Dacia 1, Chișinău",
    });
    const { id: buildingId } = await createBuilding(db, accountant, {
      clientId,
      type: "residential",
      addressLine: "str. Dacia 1",
    });
    const { id: elevatorId } = await createElevator(db, accountant, { buildingId });
    const { id: contractId } = await createContract(db, accountant, {
      clientId,
      number: `LOCK-${newId().slice(-8)}`,
      signedOn: "2025-12-10",
      validFrom: "2025-12-01",
      idleFeePolicy: "pro_rata_calendar_days",
    });
    const unit = await attachElevatorToContract(
      db,
      accountant,
      {
        contractId,
        elevatorId,
        coverageFrom: "2025-12-01",
      },
      { periodLock },
    );
    await closeMonth("2026-01-01");
    await expect(
      setMonthlyFee(
        db,
        accountant,
        { contractUnitId: unit.id, fromMonth: "2026-01", monthlyFeeBani: 100_000 },
        { periodLock },
      ),
    ).rejects.toMatchObject({ code: "period_locked" });
    await setMonthlyFee(
      db,
      accountant,
      { contractUnitId: unit.id, fromMonth: "2026-03", monthlyFeeBani: 100_000 },
      { periodLock },
    );
    // Ending coverage inside or before a closed month would rewrite what it billed.
    await expect(
      endCoverage(
        db,
        accountant,
        { contractUnitId: unit.id, lastDay: "2026-01-20" },
        { periodLock },
      ),
    ).rejects.toMatchObject({ code: "period_locked" });
    await expect(
      cancelContractUnitEntry(
        db,
        accountant,
        { contractUnitId: unit.id, reason: "Entered by mistake" },
        { periodLock },
      ),
    ).rejects.toMatchObject({ code: "period_locked" });
    // Without the port wired the service refuses to guess.
    await expect(
      setMonthlyFee(db, accountant, {
        contractUnitId: unit.id,
        fromMonth: "2026-04",
        monthlyFeeBani: 110_000,
      }),
    ).rejects.toThrow(/periodLock/);
  });

  it("replays an idempotent action for the same key instead of running it twice", async () => {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: "Asociația Replay",
      legalAddress: "str. Dacia 2, Chișinău",
    });
    const { id: buildingId } = await createBuilding(db, accountant, {
      clientId,
      type: "commercial",
      addressLine: "str. Dacia 2",
    });
    const { id: elevatorId } = await createElevator(db, accountant, { buildingId });
    const { id: contractId } = await createContract(db, accountant, {
      clientId,
      number: `RPL-${newId().slice(-8)}`,
      signedOn: "2027-01-10",
      validFrom: "2027-01-01",
      idleFeePolicy: "pro_rata_calendar_days",
    });
    const unit = await attachElevatorToContract(
      db,
      accountant,
      {
        contractId,
        elevatorId,
        coverageFrom: "2027-01-01",
      },
      { periodLock },
    );
    const runAction = createActionRunner({
      getActor: async ({ requestId }) => ({ ...accountant, requestId }),
      logger: createLogger({ level: "silent" }),
      newRequestId: newId,
      revalidate: () => undefined,
      db: () => db,
    });
    let runs = 0;
    const submit = (fee: number, key: string) =>
      runAction(
        { contractUnitId: unit.id, fromMonth: "2027-02", monthlyFeeBani: fee, idempotencyKey: key },
        setMonthlyFeeSchema,
        async (ctx, input, tx) => {
          runs += 1;
          await setMonthlyFee(tx!, ctx, input, { periodLock });
        },
        { idempotency: { scope: "register.setMonthlyFee" } },
      );
    const key = `fee-${newId()}`;
    expect(await submit(90_000, key)).toEqual({ ok: true, data: null });
    expect(await submit(90_000, key)).toEqual({ ok: true, data: null });
    expect(runs).toBe(1);
    // The same key with other values is a different request: refused.
    expect(await submit(95_000, key)).toMatchObject({
      ok: false,
      problem: { code: "idempotency_key_reused" },
    });
    const { rows } = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM audit.audit_log WHERE action = 'register.fee.set' AND entity_id = ${unit.id}`,
    );
    expect(Number(rows[0]!.n)).toBe(1);
  });
});
