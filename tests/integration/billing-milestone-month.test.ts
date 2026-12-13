import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import {
  approveStatements,
  generatePeriod,
  getCloseBlockers,
  isLockedFrom,
  saveCompanyProfile,
} from "../../src/modules/billing";
import { syncCatalog } from "../../src/modules/identity";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  setMonthlyFee,
} from "../../src/modules/register";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { approvedOffer } from "../factories/sales";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M8 phase 1 (ADR-061): a milestone statement sits in a month next to the
 * contract's servicing statement; month generation, approval and the
 * checklist leave it alone, and its source and links are fixed.
 */
describeWithDb("milestone statements beside month billing", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const now = new Date("2026-12-02T09:00:00Z");
  const deps = { periodLock: { isLockedFrom }, now: () => now };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "global_admin" }),
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
    await saveCompanyProfile(db, admin, {
      legalName: "SRL „Test Lift”",
      idno: "1003600000001",
      vatCode: "0300001",
      officeAddress: "mun. Chișinău, str. Test 1",
      legalAddress: "mun. Chișinău, str. Test 2",
      phone: "022 00-00-00",
      email: "office@example.test",
      website: "example.test",
      signerName: "Test S.",
    });
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  async function servicingContract() {
    const { id: clientId } = await createClient(db, admin, {
      legalName: `Asociația ${newId().slice(-8)}`,
      legalAddress: "str. Ismail 5, Chișinău",
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 5",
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
    const { id: elevatorId } = await createElevator(db, admin, { buildingId });
    const { id: unitId } = await attachElevatorToContract(
      db,
      admin,
      { contractId, elevatorId, coverageFrom: "2026-01-01" },
      deps,
    );
    await setMonthlyFee(
      db,
      admin,
      { contractUnitId: unitId, fromMonth: "2026-01", monthlyFeeBani: 150_000 },
      deps,
    );
    return { clientId, contractId };
  }

  /** A milestone statement with a draft version, as phase 2's issuing will write it. */
  async function milestoneStatement(contractId: string, clientId: string, milestoneId: string) {
    const id = newId();
    await db.execute(sql`
      INSERT INTO billing.billing_period (month) VALUES ('2026-11-01') ON CONFLICT DO NOTHING`);
    await db.execute(sql`
      INSERT INTO billing.statement (id, contract_id, client_id, period_month, source, milestone_id,
                                     created_by, updated_by)
      VALUES (${id}, ${contractId}, ${clientId}, '2026-11-01', 'milestone', ${milestoneId},
              ${admin.userId}, ${admin.userId})`);
    await db.execute(sql`
      INSERT INTO billing.statement_version (id, statement_id, version_no, net_bani, vat_bani, total_bani,
                                             inputs_hash, engine_version, snapshot, created_by, updated_by)
      VALUES (${newId()}, ${id}, 1, 100000, 0, 100000, ${"a".repeat(64)}, 'billing-milestone@1', '{}',
              ${admin.userId}, ${admin.userId})`);
    return id;
  }

  async function milestoneOf(contractId: string) {
    const { rows } = await db.execute<{ id: string }>(
      sql`SELECT id FROM sales.contract_milestone WHERE contract_id = ${contractId}`,
    );
    return rows[0]!.id;
  }

  it("month generation and approval leave the milestone statement alone", async () => {
    const { clientId, contractId } = await servicingContract();
    const offer = await approvedOffer(db, { admin, seller: admin, approver: admin }, { n: 1, now });
    const milestoneStatementId = await milestoneStatement(
      contractId,
      clientId,
      await milestoneOf(offer.contractId),
    );

    await generatePeriod(db, admin, { month: "2026-11" }, deps);
    const { rows } = await db.execute<{ source: string; status: string }>(sql`
      SELECT s.source, v.status FROM billing.statement s
        JOIN billing.statement_version v ON v.statement_id = s.id
       WHERE s.contract_id = ${contractId} ORDER BY s.source`);
    expect(rows).toEqual([
      { source: "milestone", status: "draft" },
      { source: "period", status: "draft" },
    ]);

    // Regeneration does not cancel or flag it as a statement without units.
    await generatePeriod(db, admin, { month: "2026-11" }, deps);
    const flags = await db.execute<{ needs_regeneration: boolean; inputs_stale: boolean }>(sql`
      SELECT needs_regeneration, inputs_stale FROM billing.statement WHERE id = ${milestoneStatementId}`);
    expect(flags.rows[0]).toEqual({ needs_regeneration: false, inputs_stale: false });

    const approved = await approveStatements(
      db,
      admin,
      { month: "2026-11", issueDate: "2026-12-02" },
      deps,
    );
    expect(approved.approved).toHaveLength(1);
    expect(approved.refused).toEqual([]);
    const milestoneVersion = await db.execute<{ status: string }>(sql`
      SELECT status FROM billing.statement_version WHERE statement_id = ${milestoneStatementId}`);
    expect(milestoneVersion.rows[0]!.status).toBe("draft");

    // A milestone draft still blocks the month's close: every document of the month is settled.
    const blockers = await getCloseBlockers(db, admin, { month: "2026-11" });
    expect(blockers.drafts).toBe(1);
  });

  it("source and milestone are fixed; a not-due milestone can't be billed", async () => {
    const { clientId, contractId } = await servicingContract();
    const offer = await approvedOffer(db, { admin, seller: admin, approver: admin }, { n: 2, now });
    const milestoneId = await milestoneOf(offer.contractId);
    const id = await milestoneStatement(contractId, clientId, milestoneId);

    await expect(
      db.execute(
        sql`UPDATE billing.statement SET source = 'period', milestone_id = NULL WHERE id = ${id}`,
      ),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    // One statement per milestone.
    await expect(milestoneStatement(contractId, clientId, milestoneId)).rejects.toMatchObject({
      cause: { code: "23505" },
    });
    // The signing milestone is not due until the contract is signed (registered).
    await expect(
      db.execute(
        sql`UPDATE sales.contract_milestone SET statement_id = ${id} WHERE id = ${milestoneId}`,
      ),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    // A date milestone can't be moved into the past to make it billable.
    await expect(
      db.execute(sql`UPDATE sales.contract_milestone SET due_kind = 'date', due_on = '2020-01-01'
                      WHERE id = ${milestoneId}`),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await db.execute(
      sql`UPDATE sales.contract_milestone SET due_at = now() WHERE id = ${milestoneId}`,
    );
    // Both links must agree: a statement of another milestone is refused at commit.
    const other = await approvedOffer(db, { admin, seller: admin, approver: admin }, { n: 3, now });
    const otherStatement = await milestoneStatement(
      contractId,
      clientId,
      await milestoneOf(other.contractId),
    );
    await expect(
      db.transaction(async (tx) => {
        await tx.execute(
          sql`UPDATE sales.contract_milestone SET statement_id = ${otherStatement} WHERE id = ${milestoneId}`,
        );
      }),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
    await db.execute(
      sql`UPDATE sales.contract_milestone SET statement_id = ${id} WHERE id = ${milestoneId}`,
    );
    await expect(
      db.execute(
        sql`UPDATE sales.contract_milestone SET statement_id = NULL WHERE id = ${milestoneId}`,
      ),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
  });
});
