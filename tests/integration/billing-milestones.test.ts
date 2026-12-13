import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createFakePdfRenderer } from "../../src/integrations/gotenberg/fake";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  createCorrection,
  exportInvoicesXml,
  findStatementsForMatching,
  listReceivables,
  recordPayment,
  renderStatementPdf,
  issueMilestoneStatement,
  saveCompanyProfile,
} from "../../src/modules/billing";
import { syncCatalog } from "../../src/modules/identity";
import {
  CONTRACT_REGISTERED,
  markMilestonesDueFor,
  registerContract,
  updateMilestones,
} from "../../src/modules/sales";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { approvedOffer } from "../factories/sales";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M8 phase 2 (ADR-061): a due milestone of a registered contract becomes one
 * approved statement and one approved invoice, however often it is issued.
 */
describeWithDb("issuing milestone statements", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const now = new Date("2026-12-14T09:00:00Z");
  const deps = { now: () => now };

  function actor(permissions: readonly PermissionCode[]): UserActor {
    return { ...admin, permissions: new Set(permissions), requestId: newId() };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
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

  async function offerWithTwoMilestones(n: number, type: "residential" | "commercial") {
    const offer = await approvedOffer(
      db,
      { admin, seller: admin, approver: admin },
      {
        n,
        now,
        type,
        milestones: (gross) => [
          { label: "Avans", amountBani: (gross * 30n) / 100n, dueKind: "signing" as const },
          {
            label: "După instalare",
            amountBani: gross - (gross * 30n) / 100n,
            dueKind: "stage" as const,
            dueStage: "installation" as const,
          },
        ],
      },
    );
    const { rows } = await db.execute<{ id: string; amount_bani: string }>(sql`
      SELECT id, amount_bani::text FROM sales.contract_milestone
       WHERE contract_id = ${offer.contractId} ORDER BY position`);
    return { ...offer, signing: rows[0]!, installation: rows[1]! };
  }

  async function register(contractId: string, number: string) {
    await registerContract(db, admin, { id: contractId, number, signedOn: "2026-12-14" }, deps);
    await markMilestonesDueFor(db, admin, {
      eventId: newId(),
      type: CONTRACT_REGISTERED,
      payload: { contractId },
      at: now,
    });
  }

  it("issues one statement and one invoice for a due milestone, with VAT split out", async () => {
    const o = await offerWithTwoMilestones(1, "commercial");
    const issue = (id: string) => issueMilestoneStatement(db, admin, { milestoneId: id }, deps);

    await expect(issue(o.signing.id)).rejects.toMatchObject({ code: "contract_not_registered" });
    await register(o.contractId, "INST-M-1");
    await expect(issue(o.installation.id)).rejects.toMatchObject({ code: "milestone_not_due" });

    // Two at once (a double click, two tabs): one statement.
    const [a, b] = await Promise.all([issue(o.signing.id), issue(o.signing.id)]);
    expect(a.statementId).toBe(b.statementId);
    expect([a.alreadyIssued, b.alreadyIssued].sort()).toEqual([false, true]);
    expect(a.number).toMatch(/^SW-2026-\d{5}$/);

    const gross = BigInt(o.signing.amount_bani);
    const { rows } = await db.execute<{
      source: string;
      total_bani: string;
      due_date: string;
      payment_status: string;
      net_bani: string;
      vat_bani: string;
      kind: string;
      vat_rate_bp: number;
    }>(sql`
      SELECT s.source, s.total_bani::text, s.due_date::text, s.payment_status,
             v.net_bani::text, v.vat_bani::text, l.kind, l.vat_rate_bp
        FROM billing.statement s
        JOIN billing.statement_version v ON v.id = s.live_version_id AND v.status = 'approved'
        JOIN billing.statement_line l ON l.statement_version_id = v.id
       WHERE s.milestone_id = ${o.signing.id}`);
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r).toMatchObject({
      source: "milestone",
      total_bani: String(gross),
      payment_status: "unpaid",
      kind: "project_work",
      vat_rate_bp: 2000,
    });
    expect(BigInt(r.net_bani) + BigInt(r.vat_bani)).toBe(gross);
    expect(r.due_date).toBe("2026-12-29");

    const invoices = await db.execute<{ status: string; total_bani: string; lines: number }>(sql`
      SELECT i.status, i.total_bani::text,
             (SELECT count(*)::int FROM billing.invoice_line l WHERE l.invoice_id = i.id) AS lines
        FROM billing.invoice i WHERE i.milestone_id = ${o.signing.id}`);
    expect(invoices.rows).toEqual([{ status: "approved", total_bani: String(gross), lines: 1 }]);

    const link = await db.execute<{ statement_id: string }>(
      sql`SELECT statement_id FROM sales.contract_milestone WHERE id = ${o.signing.id}`,
    );
    expect(link.rows[0]!.statement_id).toBe(a.statementId);

    // It goes out with the month's invoices (XML export for e-Factura).
    const exported = await exportInvoicesXml(db, admin, { month: "2026-12" });
    expect(exported.invoiceIds).toContain(a.invoiceId);
    expect(exported.xml).toContain(a.number);

    // A fixed contract amount is not recomputed by a correction.
    await expect(
      createCorrection(db, admin, { statementId: a.statementId, reason: "Wrong amount" }),
    ).rejects.toMatchObject({ code: "milestone_statement" });
  });

  it("residential installation work carries no VAT; its act renders as a milestone act", async () => {
    const o = await offerWithTwoMilestones(2, "residential");
    await register(o.contractId, "INST-M-2");
    const issued = await issueMilestoneStatement(db, admin, { milestoneId: o.signing.id }, deps);
    const renderer = createFakePdfRenderer();
    await expect(
      renderStatementPdf(
        db,
        admin,
        { storage: createFakeStorage(), renderer },
        { versionId: issued.versionId },
      ),
    ).resolves.toBe("rendered");
    expect(renderer.rendered[0]).toContain("Lucrări de instalare a ascensoarelor");
    expect(renderer.rendered[0]).toContain("Avans, contract INST-M-2");
    const { rows } = await db.execute<{ vat_bani: string; vat_treatment: string }>(sql`
      SELECT v.vat_bani::text, l.vat_treatment FROM billing.statement s
        JOIN billing.statement_version v ON v.id = s.live_version_id
        JOIN billing.statement_line l ON l.statement_version_id = v.id
       WHERE s.milestone_id = ${o.signing.id}`);
    expect(rows[0]).toEqual({ vat_bani: "0", vat_treatment: "exempt" });

    // Paid, matched and owed like a monthly statement.
    const gross = BigInt(o.signing.amount_bani);
    const owed = await listReceivables(db, admin, deps);
    expect(owed.rows.find((r) => r.clientId === o.clientId)?.outstandingBani).toBe(gross);
    const quoted = await findStatementsForMatching(db, admin, { numbers: [issued.number] });
    expect(quoted.map((q) => q.id)).toContain(issued.statementId);
    await recordPayment(
      db,
      admin,
      {
        clientId: o.clientId,
        receivedOn: "2026-12-14",
        amountBani: gross / 2n,
        method: "bank_transfer",
        allocate: "oldest",
      },
      deps,
    );
    const paid = await db.execute<{ payment_status: string; paid_bani: string }>(sql`
      SELECT payment_status, paid_bani::text FROM billing.statement WHERE id = ${issued.statementId}`);
    expect(paid.rows[0]).toEqual({ payment_status: "partial", paid_bani: String(gross / 2n) });
  });

  it("refuses a future issue date, a closed month and readers without the permissions", async () => {
    const o = await offerWithTwoMilestones(3, "commercial");
    await register(o.contractId, "INST-M-3");
    await expect(
      issueMilestoneStatement(
        db,
        admin,
        { milestoneId: o.signing.id, issueDate: "2026-10-31" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "issue_date_too_old" });
    await expect(
      issueMilestoneStatement(
        db,
        admin,
        { milestoneId: o.signing.id, issueDate: "2026-12-20" },
        deps,
      ),
    ).rejects.toMatchObject({ code: "issue_date_in_future" });
    const noSales = actor([
      "billing.statement.approve",
      "billing.statement.generate",
      "billing.read",
    ]);
    await expect(
      issueMilestoneStatement(db, noSales, { milestoneId: o.signing.id }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    const reader = actor(["billing.read", "sales.contract.read"]);
    await expect(
      issueMilestoneStatement(db, reader, { milestoneId: o.signing.id }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await db.execute(sql`
      INSERT INTO billing.billing_period (month, status, closed_at, closed_by)
      VALUES ('2026-11-01', 'closed', now(), ${admin.userId})`);
    await expect(
      issueMilestoneStatement(
        db,
        admin,
        { milestoneId: o.signing.id, issueDate: "2026-11-30" },
        deps,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("changes milestones with a reason until they are due or invoiced", async () => {
    const offer = await approvedOffer(
      db,
      { admin, seller: admin, approver: admin },
      {
        n: 4,
        now,
        type: "commercial",
        milestones: (gross) => [
          { label: "Avans", amountBani: gross / 2n, dueKind: "signing" as const },
          {
            label: "Final",
            amountBani: gross - gross / 2n,
            dueKind: "date" as const,
            dueOn: "2027-06-30",
          },
        ],
      },
    );
    const load = async () =>
      (
        await db.execute<{ id: string; version: number; label: string; amount_bani: string }>(sql`
          SELECT id, version, label, amount_bani::text FROM sales.contract_milestone
           WHERE contract_id = ${offer.contractId} ORDER BY position`)
      ).rows;
    const [first, second] = await load();
    const gross = offer.grossBani;
    const edit = (over: { amounts: [bigint, bigint]; dueOn?: string; version?: number }) =>
      updateMilestones(
        db,
        admin,
        {
          contractId: offer.contractId,
          reason: "Client asked for 40/60",
          milestones: [
            {
              id: first!.id,
              version: over.version ?? first!.version,
              label: "Avans 40%",
              amountBani: over.amounts[0],
            },
            {
              id: second!.id,
              version: second!.version,
              label: "Final",
              amountBani: over.amounts[1],
              dueOn: over.dueOn ?? "2027-06-30",
            },
          ],
        },
        deps,
      );

    const forty = (gross * 40n) / 100n;
    await expect(edit({ amounts: [forty, gross / 2n] })).rejects.toMatchObject({
      code: "milestones_total",
    });
    await expect(
      edit({ amounts: [forty, gross - forty], dueOn: "2026-12-01" }),
    ).rejects.toMatchObject({ code: "milestone_date_past" });
    await expect(
      updateMilestones(db, actor(["sales.contract.read"]), {
        contractId: offer.contractId,
        reason: "No right",
        milestones: [{ id: first!.id, version: 1, label: "X", amountBani: gross }],
      }),
    ).rejects.toBeInstanceOf(Forbidden);

    expect(await edit({ amounts: [forty, gross - forty], dueOn: "2027-07-31" })).toEqual({
      changed: 2,
    });
    const after = await load();
    expect(after.map((m) => [m.label, BigInt(m.amount_bani)])).toEqual([
      ["Avans 40%", forty],
      ["Final", gross - forty],
    ]);
    // The same edit again from a stale form.
    await expect(edit({ amounts: [forty, gross - forty] })).rejects.toMatchObject({
      code: "stale_milestone",
    });

    // Once due (signing), the advance is fixed.
    await register(offer.contractId, "INST-M-4");
    const due = await load();
    await expect(
      updateMilestones(
        db,
        admin,
        {
          contractId: offer.contractId,
          reason: "Too late",
          milestones: [
            { id: due[0]!.id, version: due[0]!.version, label: "Avans", amountBani: forty },
          ],
        },
        deps,
      ),
    ).rejects.toMatchObject({ code: "milestone_fixed" });

    const audit = await db.execute<{ reason: string }>(sql`
      SELECT reason FROM audit.audit_log
       WHERE action = 'sales.milestone.update' AND entity_id = ${offer.contractId}`);
    expect(audit.rows).toEqual([{ reason: "Client asked for 40/60" }]);
  });
});
