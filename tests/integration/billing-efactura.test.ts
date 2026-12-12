import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { vi } from "vitest";

import { createFakeEFactura, type FakeEFactura } from "../../src/integrations/efactura/fake";
import {
  approveStatements,
  closePeriod,
  createCorrection,
  EFACTURA_MAX_ATTEMPTS,
  type EFacturaGatewayFactory,
  exportInvoicesXml,
  generatePeriod,
  getEFacturaSettings,
  isLockedFrom,
  issueInvoices,
  listMonthInvoices,
  markInvoicesExported,
  processEFacturaUploads,
  requestEFacturaUpload,
  saveCompanyProfile,
  saveEFacturaSettings,
  syncEFacturaStatuses,
} from "../../src/modules/billing";
import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  setMonthlyFee,
} from "../../src/modules/register";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { createSecretBox, parseMasterKeys } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M2 phase 10 (plan row 10, ADR-054): issuing invoices, uploading them to
 * e-Factura through the fake with lost answers and refusals, status sync,
 * and the manual XML route. "A timeout then a retry creates exactly one
 * invoice in the fake."
 */
describeWithDb("billing e-Factura", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  const box = createSecretBox(parseMasterKeys(`1:${randomBytes(32).toString("base64")}`));
  const t0 = new Date("2026-12-02T09:00:00Z");
  const deps = { periodLock: { isLockedFrom }, now: () => t0 };
  const worker = systemActor("worker:efactura", ["billing.efactura.upload"], {
    requestId: newId(),
  });

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  const at = (minutes: number) => () => new Date(t0.getTime() + minutes * 60_000);

  function fakeFactory(): { fake: FakeEFactura; factory: EFacturaGatewayFactory } {
    const fake = createFakeEFactura({ signAfterChecks: 2 });
    return { fake, factory: { mode: "fake", create: () => fake } };
  }

  const randomIdno = () =>
    `10${Array.from({ length: 11 }, () => Math.floor(Math.random() * 10)).join("")}`;

  async function billedClient(month: string, opts: { idno?: string | null } = {}) {
    const { id: clientId } = await createClient(db, accountant, {
      legalName: `Client ${newId().slice(-8)} SRL`,
      legalAddress: "str. Ismail 5, Chișinău",
      idno: opts.idno === undefined ? randomIdno() : opts.idno,
      documentLocale: "ro",
    });
    const { id: buildingId } = await createBuilding(db, accountant, {
      clientId,
      type: "commercial",
      addressLine: "str. Ismail 5",
    });
    const { id: contractId } = await createContract(
      db,
      accountant,
      {
        clientId,
        number: `C-${newId().slice(-10)}`,
        signedOn: "2025-12-20",
        validFrom: `${month}-01`,
        idleFeePolicy: "pro_rata_calendar_days",
      },
      deps,
    );
    const { id: elevatorId } = await createElevator(db, accountant, { buildingId });
    const { id: unitId } = await attachElevatorToContract(
      db,
      accountant,
      { contractId, elevatorId, coverageFrom: `${month}-01` },
      deps,
    );
    await setMonthlyFee(
      db,
      accountant,
      { contractUnitId: unitId, fromMonth: month, monthlyFeeBani: 100_000 },
      deps,
    );
    return { clientId, contractId };
  }

  async function approveMonth(month: string) {
    await generatePeriod(db, accountant, { month }, deps);
    await approveStatements(db, accountant, { month }, deps);
  }

  async function invoiceOf(clientId: string, month: string) {
    const { rows } = await db.execute<{
      id: string;
      status: string;
      supplier_reference: string | null;
    }>(sql`
      SELECT id, status, supplier_reference FROM billing.invoice
       WHERE client_id = ${clientId} AND period_month = ${`${month}-01`}::date
       ORDER BY version_no DESC LIMIT 1`);
    return rows[0]!;
  }

  async function versionStatuses(clientId: string, month: string) {
    const { rows } = await db.execute<{ status: string }>(sql`
      SELECT v.status FROM billing.statement_version v
        JOIN billing.statement s ON s.id = v.statement_id
       WHERE s.client_id = ${clientId} AND s.period_month = ${`${month}-01`}::date
       ORDER BY v.version_no`);
    return rows.map((r) => r.status);
  }

  async function submissionOf(invoiceId: string) {
    const { rows } = await db.execute<{
      state: string;
      attempts: number;
      seria: string | null;
      number: string | null;
      last_error: string | null;
    }>(sql`
      SELECT state, attempts, seria, number, last_error FROM billing.efactura_submission
       WHERE invoice_id = ${invoiceId}`);
    return rows[0];
  }

  async function problemNotices(month: string) {
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM notifications.notification
       WHERE template = 'billing.efactura.problem' AND data->>'month' = ${month}`);
    return rows[0]!.n;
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

  it("a lost answer, then a retry, makes exactly one draft; signing lets the month close", async () => {
    const month = "2026-03";
    const { clientId } = await billedClient(month);
    await approveMonth(month);
    const { fake, factory } = fakeFactory();

    const listed = await listMonthInvoices(db, accountant, { month }, { mode: "fake" });
    expect(listed.invoices).toHaveLength(1);
    expect(listed.invoices[0]).toMatchObject({ status: "draft", problems: [] });
    expect(listed.sending).toEqual({ mode: "fake", configured: true });
    // Only approved invoices go out.
    await expect(
      requestEFacturaUpload(db, accountant, { month }, { mode: "fake", now: at(0) }),
    ).resolves.toEqual({ queued: 0, refused: [] });

    await expect(issueInvoices(db, accountant, { month }, deps)).resolves.toEqual({
      issued: 1,
      nothingToSend: 0,
      toCancel: [],
    });
    const invoice = await invoiceOf(clientId, month);
    expect(invoice.status).toBe("approved");

    await expect(
      requestEFacturaUpload(db, accountant, { month }, { mode: "fake", now: at(0) }),
    ).resolves.toEqual({ queued: 1, refused: [] });
    const { rows: events } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM platform.outbox
       WHERE event_type = 'billing.efactura.upload_requested.v1'`);
    expect(events[0]!.n).toBe(1);

    // e-Factura makes the draft, but the answer is lost.
    fake.script = ["timeout_after"];
    const first = await processEFacturaUploads(db, worker, { factory, box: null, now: at(0) });
    expect(first).toMatchObject({ posted: 1, created: 0, unknown: 1 });
    expect(fake.drafts).toHaveLength(1);
    expect(await submissionOf(invoice.id)).toMatchObject({ state: "unknown", attempts: 1 });
    expect((await invoiceOf(clientId, month)).status).toBe("approved");

    // Not due yet: nothing is posted.
    await processEFacturaUploads(db, worker, { factory, box: null, now: at(1) });
    expect(fake.posts).toBe(1);

    // The retry searches first, finds the draft and does not post again.
    const second = await processEFacturaUploads(db, worker, { factory, box: null, now: at(3) });
    expect(second).toMatchObject({ posted: 0, created: 1 });
    expect(fake.posts).toBe(1);
    expect(fake.drafts).toHaveLength(1);
    expect(await submissionOf(invoice.id)).toMatchObject({
      state: "draft_created",
      attempts: 2,
      seria: "FAK",
      number: "0000001",
      last_error: null,
    });
    expect(await invoiceOf(clientId, month)).toMatchObject({
      status: "uploaded",
      supplier_reference: "FAK 0000001",
    });
    expect(await versionStatuses(clientId, month)).toEqual(["uploaded"]);

    // First check after 10 minutes: still a draft; the next one, an hour later, sees it signed.
    await expect(
      syncEFacturaStatuses(db, worker, { factory, box: null, now: at(5) }),
    ).resolves.toMatchObject({ checked: 0 });
    await expect(
      syncEFacturaStatuses(db, worker, { factory, box: null, now: at(15) }),
    ).resolves.toMatchObject({ checked: 1, signed: 0 });
    await expect(
      syncEFacturaStatuses(db, worker, { factory, box: null, now: at(80) }),
    ).resolves.toMatchObject({ checked: 1, signed: 1 });
    expect((await invoiceOf(clientId, month)).status).toBe("signed");
    expect(await versionStatuses(clientId, month)).toEqual(["signed"]);

    await closePeriod(db, accountant, { month }, deps);
    const { rows: audit } = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${invoice.id} ORDER BY occurred_at, id`);
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        "billing.invoice.issue",
        "billing.efactura.upload",
        "billing.efactura.signed",
      ]),
    );
  });

  it("isolates a refused invoice, retries lost requests once and reports refusals", async () => {
    const month = "2026-04";
    const a = await billedClient(month);
    const b = await billedClient(month);
    const noIdno = await billedClient(month, { idno: null });
    await approveMonth(month);
    await issueInvoices(db, accountant, { month }, deps);
    const { fake, factory } = fakeFactory();
    const ia = await invoiceOf(a.clientId, month);
    const ib = await invoiceOf(b.clientId, month);
    const ic = await invoiceOf(noIdno.clientId, month);

    // Earlier tests' contracts bill this month too: name this test's invoices.
    const sent = await requestEFacturaUpload(
      db,
      accountant,
      { month, invoiceIds: [ia.id, ib.id, ic.id] },
      { mode: "fake", now: at(0) },
    );
    expect(sent.queued).toBe(2);
    expect(sent.refused).toEqual([{ invoiceId: ic.id, problems: ["buyer_idno"] }]);

    // The batch is refused; one at a time (claim order = id order), a is accepted and b refused.
    const aFirst = [ia.id, ib.id].sort()[0] === ia.id;
    fake.script = aFirst ? ["reject", "ok", "reject"] : ["reject", "reject", "ok"];
    const run = await processEFacturaUploads(db, worker, { factory, box: null, now: at(0) });
    expect(run).toMatchObject({ created: 1, failed: 1 });
    expect((await submissionOf(ia.id))?.state).toBe("draft_created");
    expect(await submissionOf(ib.id)).toMatchObject({
      state: "failed",
      last_error: "refused by e-Factura: fake: XML incorect",
    });
    expect(await problemNotices(month)).toBeGreaterThanOrEqual(1);

    // Sending again requeues the failed one; the request is lost before e-Factura sees it.
    await expect(
      requestEFacturaUpload(
        db,
        accountant,
        { month, invoiceIds: [ib.id] },
        { mode: "fake", now: at(1) },
      ),
    ).resolves.toEqual({ queued: 1, refused: [] });
    fake.script = ["timeout_before"];
    await processEFacturaUploads(db, worker, { factory, box: null, now: at(1) });
    expect((await submissionOf(ib.id))?.state).toBe("unknown");
    // Within 30 minutes of a post the worker only searches; then it posts again, once.
    await processEFacturaUploads(db, worker, { factory, box: null, now: at(20) });
    expect((await submissionOf(ib.id))?.state).toBe("unknown");
    expect(fake.drafts.filter((d) => d.externalId === ib.id)).toHaveLength(0);
    await processEFacturaUploads(db, worker, { factory, box: null, now: at(40) });
    expect((await submissionOf(ib.id))?.state).toBe("draft_created");
    expect(fake.drafts.filter((d) => d.externalId === ib.id)).toHaveLength(1);
    expect(fake.drafts.filter((d) => d.externalId === ia.id)).toHaveLength(1);

    // The buyer refuses a: the invoice and its statement are rejected, uploaders notified.
    const before = await problemNotices(month);
    fake.refuse(ia.id);
    const sync = await syncEFacturaStatuses(db, worker, { factory, box: null, now: at(120) });
    expect(sync.rejected).toBe(1);
    expect((await invoiceOf(a.clientId, month)).status).toBe("rejected");
    expect(await versionStatuses(a.clientId, month)).toEqual(["rejected"]);
    expect(await problemNotices(month)).toBeGreaterThan(before);
    await expect(closePeriod(db, accountant, { month }, deps)).rejects.toMatchObject({
      code: "period_not_closable",
    });
  });

  it("gives up after the last attempt without an answer", async () => {
    const month = "2026-05";
    const { clientId } = await billedClient(month);
    await approveMonth(month);
    await issueInvoices(db, accountant, { month }, deps);
    const { fake, factory } = fakeFactory();
    await requestEFacturaUpload(db, accountant, { month }, { mode: "fake", now: at(0) });
    const invoice = await invoiceOf(clientId, month);
    fake.script = Array.from({ length: EFACTURA_MAX_ATTEMPTS }, () => "timeout_before" as const);
    for (let i = 0; i < EFACTURA_MAX_ATTEMPTS; i++) {
      await processEFacturaUploads(db, worker, { factory, box: null, now: at(i * 120) });
    }
    const row = await submissionOf(invoice.id);
    expect(row).toMatchObject({ state: "failed", attempts: EFACTURA_MAX_ATTEMPTS });
    expect(row?.last_error).toMatch(/^no answer after 8 attempts/);
    expect(fake.drafts).toHaveLength(0);
  });

  it("exports XML, marks it exported, and replaces an invoice only when it is safe", async () => {
    const month = "2026-06";
    const a = await billedClient(month);
    const noIdno = await billedClient(month, { idno: null });
    await approveMonth(month);
    await issueInvoices(db, accountant, { month }, deps);
    const ia = await invoiceOf(a.clientId, month);
    const ic = await invoiceOf(noIdno.clientId, month);

    const reader = actor(accountant.userId, "viewer", ["billing.read"]);
    await expect(exportInvoicesXml(db, reader, { month })).rejects.toMatchObject({
      code: "forbidden",
    });
    const exported = await exportInvoicesXml(db, accountant, { month });
    // Earlier tests' contracts bill this month too.
    expect(exported.invoiceIds).toContain(ia.id);
    expect(exported.invoiceIds).not.toContain(ic.id);
    expect(exported.skipped.find((v) => v.id === ic.id)?.problems).toEqual(["buyer_idno"]);
    expect(exported.xml).toContain(`<id>${ia.id}</id>`);
    expect(exported.xml).toContain('TVA="20"');

    // Downloading is a read (billing.export); saying it was filed is the uploader's call.
    const management = actor(accountant.userId, "management", ["billing.read", "billing.export"]);
    await expect(exportInvoicesXml(db, management, { month })).resolves.toBeTruthy();
    await expect(
      markInvoicesExported(db, management, { month, invoiceIds: [ia.id] }, deps),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      markInvoicesExported(db, accountant, { month, invoiceIds: [ia.id] }, deps),
    ).resolves.toEqual({ exported: 1 });
    expect((await invoiceOf(a.clientId, month)).status).toBe("exported");
    expect(await versionStatuses(a.clientId, month)).toEqual(["exported"]);
    await expect(
      markInvoicesExported(db, accountant, { month, invoiceIds: [ia.id] }, deps),
    ).rejects.toMatchObject({ code: "not_exportable" });
    await expect(
      requestEFacturaUpload(
        db,
        accountant,
        { month, invoiceIds: [ia.id] },
        { mode: "fake", now: at(0) },
      ),
    ).rejects.toMatchObject({ code: "not_sendable" });

    // A correction replaces the exported invoice (nothing was uploaded, nothing to cancel).
    const { rows } = await db.execute<{ id: string }>(sql`
      SELECT id FROM billing.statement WHERE client_id = ${a.clientId}
         AND period_month = ${`${month}-01`}::date`);
    const statementId = rows[0]!.id;
    await createCorrection(db, accountant, { statementId, reason: "fee typo" }, deps);
    await approveStatements(db, accountant, { month }, deps);
    await expect(issueInvoices(db, accountant, { month }, deps)).resolves.toMatchObject({
      issued: 1,
      toCancel: [],
    });
    const statuses = await db.execute<{ status: string }>(sql`
      SELECT status FROM billing.invoice WHERE client_id = ${a.clientId}
         AND period_month = ${`${month}-01`}::date ORDER BY version_no`);
    expect(statuses.rows.map((r) => r.status)).toEqual(["superseded", "approved"]);

    // While the new version's upload is queued, a second correction can't replace it.
    const { factory } = fakeFactory();
    const current = await invoiceOf(a.clientId, month);
    await requestEFacturaUpload(
      db,
      accountant,
      { month, invoiceIds: [current.id] },
      { mode: "fake", now: at(0) },
    );
    await createCorrection(db, accountant, { statementId, reason: "second fix" }, deps);
    await approveStatements(db, accountant, { month }, deps);
    await expect(issueInvoices(db, accountant, { month }, deps)).rejects.toMatchObject({
      code: "efactura_upload_pending",
    });
    // Once e-Factura has the draft, issuing goes ahead and names the draft to cancel.
    await processEFacturaUploads(db, worker, { factory, box: null, now: at(0) });
    await expect(issueInvoices(db, accountant, { month }, deps)).resolves.toMatchObject({
      issued: 1,
      toCancel: [{ seria: "FAK", number: "0000001" }],
    });
  });

  it("keeps the API password sealed and out of the audit log", async () => {
    const soap: EFacturaGatewayFactory = { mode: "soap", create: () => null };
    const month = "2026-07";
    const { clientId } = await billedClient(month);
    await approveMonth(month);
    await issueInvoices(db, accountant, { month }, deps);
    await expect(
      requestEFacturaUpload(db, accountant, { month }, { mode: "soap", now: at(0) }),
    ).rejects.toMatchObject({ code: "efactura_not_configured" });
    await expect(
      processEFacturaUploads(db, worker, { factory: soap, box, now: at(0) }),
    ).resolves.toMatchObject({ outcome: "not_configured" });

    const settings = { username: "api-user", endpoint: "https://api-test.fisc.md/Service.svc" };
    await expect(saveEFacturaSettings(db, accountant, settings, { box })).rejects.toMatchObject({
      code: "efactura_password_required",
    });
    // Generated per run, so no fixed password sits in the repository.
    const secret = `Pw${randomBytes(9).toString("base64url")}`;
    await saveEFacturaSettings(db, accountant, { ...settings, password: secret }, { box });
    await saveEFacturaSettings(db, accountant, { ...settings, username: "api-user-2" }, { box });
    await expect(
      saveEFacturaSettings(
        db,
        accountant,
        { ...settings, password: secret, endpoint: "https://evil.example/Service.svc" },
        { box },
      ),
    ).rejects.toBeTruthy();
    expect(await getEFacturaSettings(db, accountant, { mode: "soap" })).toMatchObject({
      configured: true,
      username: "api-user-2",
      endpoint: settings.endpoint,
    });
    const clerk = actor(accountant.userId, "accounting", ["billing.read", "billing.export"]);
    await expect(getEFacturaSettings(db, clerk, { mode: "soap" })).rejects.toMatchObject({
      code: "forbidden",
    });

    const { rows: stored } = await db.execute<{ raw: string; meta: string }>(sql`
      SELECT encode(ciphertext, 'escape') AS raw, meta::text FROM platform.integration_credential
       WHERE provider = 'efactura'`);
    expect(stored[0]!.raw).not.toContain(secret);
    expect(stored[0]!.meta).not.toContain(secret);
    const { rows: audit } = await db.execute<{ row: string }>(sql`
      SELECT row_to_json(a)::text AS row FROM audit.audit_log a
       WHERE entity_type = 'integration_credential'`);
    expect(audit).toHaveLength(2);
    for (const a of audit) expect(a.row).not.toContain(secret);

    // Configured: the request is taken; the worker builds the adapter from the sealed user.
    const create = vi.fn((credentials: unknown) => (credentials ? null : null));
    const own = await invoiceOf(clientId, month);
    await expect(
      requestEFacturaUpload(
        db,
        accountant,
        { month, invoiceIds: [own.id] },
        { mode: "soap", now: at(0) },
      ),
    ).resolves.toMatchObject({ queued: 1 });
    await processEFacturaUploads(db, worker, {
      factory: { mode: "soap", create },
      box,
      now: at(0),
    });
    expect(create).toHaveBeenCalledWith({
      username: "api-user-2",
      endpoint: settings.endpoint,
      password: secret,
    });
  });
});
