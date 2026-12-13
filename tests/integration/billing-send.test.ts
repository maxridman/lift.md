import { createHash, randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createFakePdfRenderer } from "../../src/integrations/gotenberg/fake";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { createFakeMailer } from "../../src/integrations/smtp/fake";
import {
  exportInvoicesXml,
  issueMilestoneStatement,
  listDocumentEmails,
  markInvoicesExported,
  previewDocumentSend,
  renderStatementPdf,
  saveCompanyProfile,
  sendDocuments,
  sendStatementDocuments,
} from "../../src/modules/billing";
import { syncCatalog } from "../../src/modules/identity";
import { deliver } from "../../src/modules/notifications";
import { addContact } from "../../src/modules/register";
import {
  CONTRACT_REGISTERED,
  markMilestonesDueFor,
  registerContract,
} from "../../src/modules/sales";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { approvedOffer } from "../factories/sales";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

const box = createSecretBox(new Map([[1, randomBytes(32)]]));

/**
 * M8 phase 4 (ADR-061): a sent invoice's statements go by email to the
 * client's document recipients once their PDFs exist; the rest is listed
 * with the reason, and every send is in the log.
 */
describeWithDb("sending documents to clients", () => {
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

  const storage = createFakeStorage();

  it("emails a milestone's act once the invoice is out, and logs each send", async () => {
    const o = await offerWithTwoMilestones(1, "commercial");
    await register(o.contractId, "INST-S-1");
    const issued = await issueMilestoneStatement(db, admin, { milestoneId: o.signing.id }, deps);

    // Not sent to e-Factura yet: the client doesn't hear of it.
    await expect(
      sendStatementDocuments(db, admin, { statementId: issued.statementId }),
    ).rejects.toMatchObject({ code: "invoice_not_sent" });
    await exportInvoicesXml(db, admin, { month: "2026-12" });
    await markInvoicesExported(
      db,
      admin,
      { month: "2026-12", invoiceIds: [issued.invoiceId!] },
      deps,
    );
    await expect(
      sendStatementDocuments(db, admin, { statementId: issued.statementId }),
    ).rejects.toMatchObject({ code: "pdf_pending" });
    await renderStatementPdf(
      db,
      admin,
      { storage, renderer: createFakePdfRenderer() },
      { versionId: issued.versionId },
    );
    await expect(
      sendStatementDocuments(db, admin, { statementId: issued.statementId }),
    ).rejects.toMatchObject({ code: "no_address" });

    await addContact(db, admin, {
      clientId: o.clientId,
      fullName: "Ana Contabil",
      email: "ana@example.test",
      receivesDocuments: true,
    });
    await addContact(db, admin, {
      clientId: o.clientId,
      fullName: "Ion Tehnic",
      email: "ion@example.test",
    });
    const preview = await previewDocumentSend(db, admin, {
      month: "2026-12",
      clientIds: [o.clientId],
    });
    expect(preview).toMatchObject([
      {
        invoiceId: issued.invoiceId,
        recipients: ["ana@example.test"],
        skip: null,
        reference: issued.number,
      },
    ]);

    expect(await sendStatementDocuments(db, admin, { statementId: issued.statementId })).toEqual({
      queued: 1,
    });
    // The month's send doesn't mail it twice; the statement's own send is a deliberate resend.
    expect(
      await sendDocuments(db, admin, { month: "2026-12", clientIds: [o.clientId] }),
    ).toMatchObject({
      queued: 0,
      skipped: [{ invoiceId: issued.invoiceId, skip: "already_sent" }],
    });
    expect(await sendStatementDocuments(db, admin, { statementId: issued.statementId })).toEqual({
      queued: 1,
    });
    const log = await listDocumentEmails(db, admin, { statementId: issued.statementId });
    expect(log).toHaveLength(2);
    expect(log.every((l) => l.recipient === "ana@example.test" && l.status === "queued")).toBe(
      true,
    );

    const mailer = createFakeMailer();
    const outcome = await deliver(
      db,
      { mailer, box, storage },
      { eventId: newId(), deliveryId: log[0]!.id, retryCount: 0, retryLimit: 5 },
    );
    expect(outcome).toBe("sent");
    const mail = mailer.sent[0]!;
    expect(mail.subject).toContain("etapa de plată „Avans”");
    expect(mail.text).toContain(issued.number);
    expect(mail.replyTo).toBe("office@example.test");
    const pdf = await db.execute<{ sha256: string }>(sql`
      SELECT f.sha256 FROM documents.file f
        JOIN billing.statement_version v ON v.pdf_file_id = f.id WHERE v.id = ${issued.versionId}`);
    expect(createHash("sha256").update(mail.attachments![0]!.content).digest("hex")).toBe(
      pdf.rows[0]!.sha256,
    );

    const audit = await db.execute<{ after: Record<string, unknown> }>(sql`
      SELECT after FROM audit.audit_log WHERE action = 'billing.documents.send' ORDER BY occurred_at`);
    expect(audit.rows.map((r) => r.after)).toContainEqual({
      month: "2026-12",
      clients: 1,
      emails: 0,
      invoices: 0,
      skipped: 1,
    });
    // A reader who doesn't send sees the address only roughly.
    const masked = await listDocumentEmails(db, actor(["billing.read"]), {
      statementId: issued.statementId,
    });
    expect(masked[0]!.recipient).toBe("a***@example.test");
    expect(JSON.stringify(audit.rows)).not.toContain("@");
  });

  it("needs billing.email.send to send and billing.read to read the log", async () => {
    const reader = actor(["billing.read"]);
    await expect(sendDocuments(db, reader, { month: "2026-12" })).rejects.toBeInstanceOf(Forbidden);
    await expect(previewDocumentSend(db, reader, { month: "2026-12" })).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(
      listDocumentEmails(db, actor(["billing.email.send"]), { month: "2026-12" }),
    ).rejects.toBeInstanceOf(Forbidden);
    expect(Array.isArray(await listDocumentEmails(db, reader, { month: "2026-12" }))).toBe(true);
  });
});
