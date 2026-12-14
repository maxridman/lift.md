import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakePdfRenderer } from "../../src/integrations/gotenberg/fake";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  approveStatements,
  generatePeriod,
  getCompanyProfile,
  getStatement,
  isLockedFrom,
  monthStatementPdfs,
  renderStatementPdf,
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
import { fileDownloadUrl } from "../../src/modules/documents";
import { recordIdlePeriod } from "../../src/modules/servicing";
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
 * M2 phase 8 (plan row 8): approval, gapless numbering, the month invoice
 * per client and the Forma 2 PDF.
 */
describeWithDb("billing approval", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  const deps = { periodLock: { isLockedFrom }, now: () => new Date("2026-12-02T09:00:00Z") };
  const pdfActor = systemActor("worker:billing.render-pdf", ["billing.read"], {
    requestId: newId(),
  });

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
    }
    return { clientId, contractId, elevators };
  }

  async function statementOf(contractId: string, month: string) {
    const { rows } = await db.execute<{
      id: string;
      number: string | null;
      issue_date: string | null;
      due_date: string | null;
      live_version_id: string | null;
      needs_regeneration: boolean;
      total_bani: string;
    }>(sql`
      SELECT id, number, issue_date::text, due_date::text, live_version_id, needs_regeneration,
             total_bani::text FROM billing.statement
       WHERE contract_id = ${contractId} AND period_month = ${`${month}-01`}::date`);
    return rows[0]!;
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
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("needs the company details before the first approval", async () => {
    await contractWith([100_000]);
    await generatePeriod(db, accountant, { month: "2026-02" }, deps);
    await expect(
      approveStatements(db, accountant, { month: "2026-02" }, deps),
    ).rejects.toMatchObject({ code: "company_profile_missing" });
    expect(await getCompanyProfile(db, accountant)).toBeNull();
    const reader = actor(accountant.userId, "viewer", ["billing.read"]);
    await expect(saveCompanyProfile(db, reader, profile)).rejects.toMatchObject({
      code: "forbidden",
    });
    await saveCompanyProfile(db, accountant, profile, deps);
    expect(await getCompanyProfile(db, accountant)).toMatchObject({ idno: "1003600000001" });
    await expect(
      saveCompanyProfile(db, accountant, { ...profile, idno: "123" }),
    ).rejects.toBeTruthy();
  });

  it("approves with gapless numbers, dates, a frozen snapshot, an invoice per client and a PDF job", async () => {
    const a = await contractWith([150_000, 150_000], { number: "A-001" });
    const b = await contractWith([90_000], { type: "commercial", number: "A-002" });
    await generatePeriod(db, accountant, { month: "2026-03" }, deps);
    const result = await approveStatements(db, accountant, { month: "2026-03" }, deps);
    // Generation covers every contract, the earlier test's too: 3 statements.
    expect(result.refused).toEqual([]);
    expect(result.invoices).toBe(3);
    const numbers = result.approved.map((r) => r.number);
    expect(numbers).toEqual(["SW-2026-00001", "SW-2026-00002", "SW-2026-00003"]);

    const sa = await statementOf(a.contractId, "2026-03");
    expect(sa).toMatchObject({
      number: "SW-2026-00001",
      issue_date: "2026-03-31",
      due_date: "2026-04-15",
      total_bani: "300000",
    });
    const { rows: version } = await db.execute<{ status: string; snapshot: { document: unknown } }>(
      sql`SELECT status, snapshot FROM billing.statement_version WHERE id = ${sa.live_version_id}`,
    );
    expect(version[0]!.status).toBe("approved");
    expect(version[0]!.snapshot.document).toMatchObject({
      locale: "ro",
      supplier: { idno: "1003600000001", signerName: "Test S." },
      contract: { number: "A-001", paymentTermsDays: 15 },
    });

    const { rows: invoices } = await db.execute<{
      client_id: string;
      status: string;
      total_bani: string;
      links: number;
      lines: number;
    }>(sql`
      SELECT i.client_id, i.status, i.total_bani::text AS total_bani,
             (SELECT count(*)::int FROM billing.invoice_statement x WHERE x.invoice_id = i.id) AS links,
             (SELECT count(*)::int FROM billing.invoice_line l WHERE l.invoice_id = i.id) AS lines
        FROM billing.invoice i WHERE i.period_month = '2026-03-01'
         AND i.client_id IN (${a.clientId}, ${b.clientId}) ORDER BY i.total_bani`);
    expect(invoices).toEqual([
      { client_id: b.clientId, status: "draft", total_bani: "108000", links: 1, lines: 1 },
      { client_id: a.clientId, status: "draft", total_bani: "300000", links: 1, lines: 1 },
    ]);

    const { rows: events } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM platform.outbox
       WHERE event_type = 'billing.statement.approved.v1' AND aggregate_id = ${sa.live_version_id}`);
    expect(events[0]!.n).toBe(1);

    // Nothing left to approve: a second run is a no-op and numbers don't move.
    const again = await approveStatements(db, accountant, { month: "2026-03" }, deps);
    expect(again).toMatchObject({ approved: [], refused: [], invoices: 0 });
  });

  it("gives gapless numbers to concurrent approvals", async () => {
    const contracts = await Promise.all(
      Array.from({ length: 6 }, (_, i) => contractWith([50_000], { number: `P-${i}` })),
    );
    await generatePeriod(db, accountant, { month: "2026-04" }, deps);
    const { rows } = await db.execute<{ id: string }>(sql`
      SELECT id FROM billing.statement WHERE period_month = '2026-04-01' ORDER BY id`);
    const ids = rows.map((r) => r.id);
    const halves = [ids.filter((_, i) => i % 2 === 0), ids.filter((_, i) => i % 2 === 1)];
    const results = await Promise.all(
      halves.map((statementIds) =>
        approveStatements(db, accountant, { month: "2026-04", statementIds }, deps),
      ),
    );
    const numbers = results.flatMap((r) => r.approved.map((x) => Number(x.number.slice(-5))));
    expect(contracts).toHaveLength(6);
    expect(numbers).toHaveLength(ids.length);
    const sorted = [...numbers].sort((x, y) => x - y);
    expect(sorted).toEqual(sorted.map((_, i) => sorted[0]! + i));
  });

  it("refuses changed inputs, blocking warnings and an unready month", async () => {
    const changed = await contractWith([120_000]);
    const zeroFee = await contractWith([0]);
    await generatePeriod(db, accountant, { month: "2026-05" }, deps);
    // A confirmed-later change: the stop is reported, so the month is not ready.
    await recordIdlePeriod(
      db,
      accountant,
      {
        elevatorId: changed.elevators[0]!,
        from: "2026-05-10",
        until: "2026-05-12",
        // A breakdown leaves billing by default (ADR-077), so the fee changes.
        reason: "breakdown",
      },
      deps,
    );
    await expect(
      approveStatements(db, accountant, { month: "2026-05" }, deps),
    ).rejects.toMatchObject({ code: "period_not_ready" });
    await db.execute(sql`
      UPDATE servicing.idle_period SET status = 'confirmed', confirmed_by = ${accountant.userId},
             confirmed_at = now() WHERE elevator_id = ${changed.elevators[0]!}`);
    const result = await approveStatements(db, accountant, { month: "2026-05" }, deps);
    const byStatement = Object.fromEntries(result.refused.map((r) => [r.statementId, r.reason]));
    const sc = await statementOf(changed.contractId, "2026-05");
    const sz = await statementOf(zeroFee.contractId, "2026-05");
    expect(byStatement[sc.id]).toBe("inputs_changed");
    expect(byStatement[sz.id]).toBe("blocking_warning");
    expect(sc.number).toBeNull();
    expect((await statementOf(changed.contractId, "2026-05")).needs_regeneration).toBe(true);
  });

  it("refuses callers without approve or generate, and a closed month", async () => {
    const onlyApprove = actor(accountant.userId, "x", [
      "billing.read",
      "billing.statement.approve",
    ]);
    await expect(
      approveStatements(db, onlyApprove, { month: "2026-03" }, deps),
    ).rejects.toMatchObject({ code: "forbidden" });
    await db.execute(sql`
      INSERT INTO billing.billing_period (month, status, closed_at, closed_by)
      VALUES ('2026-01-01', 'closed', now(), ${accountant.userId})
      ON CONFLICT (month) DO UPDATE SET status = 'closed', closed_at = now(), closed_by = ${accountant.userId}`);
    await expect(
      approveStatements(db, accountant, { month: "2026-01" }, deps),
    ).rejects.toMatchObject({ code: "period_locked" });
    await expect(
      approveStatements(db, accountant, { month: "2026-03", issueDate: "2026-02-28" }, deps),
    ).rejects.toBeTruthy();
    await expect(
      approveStatements(db, accountant, { month: "2026-03", issueDate: "2026-06-30" }, deps),
    ).rejects.toBeTruthy();
    await db.execute(sql`
      UPDATE billing.billing_period SET status = 'review', closed_at = NULL, closed_by = NULL,
             reopen_count = reopen_count + 1
       WHERE month = '2026-01-01'`);
  });

  it("renders the Forma 2 PDF once, in the client's language, with the VAT wording", async () => {
    const ru = await contractWith([200_000], { locale: "ru", number: "R-1" });
    const com = await contractWith([100_000], { type: "commercial", number: "R-2" });
    await generatePeriod(db, accountant, { month: "2026-06" }, deps);
    await approveStatements(db, accountant, { month: "2026-06" }, deps);
    const storage = createFakeStorage();
    const renderer = createFakePdfRenderer();
    const sr = await statementOf(ru.contractId, "2026-06");
    const sc = await statementOf(com.contractId, "2026-06");

    expect(
      (await getStatement(db, accountant, { statementId: sr.id })).current.pdfFileId,
    ).toBeNull();
    renderer.failNext();
    await expect(
      renderStatementPdf(db, pdfActor, { storage, renderer }, { versionId: sr.live_version_id! }),
    ).rejects.toThrow("renderer unavailable");
    expect(
      await renderStatementPdf(
        db,
        pdfActor,
        { storage, renderer },
        { versionId: sr.live_version_id! },
      ),
    ).toBe("rendered");
    expect(
      await renderStatementPdf(
        db,
        pdfActor,
        { storage, renderer },
        { versionId: sr.live_version_id! },
      ),
    ).toBe("already_rendered");
    expect(
      await renderStatementPdf(
        db,
        pdfActor,
        { storage, renderer },
        { versionId: sc.live_version_id! },
      ),
    ).toBe("rendered");

    const [ruHtml, comHtml] = renderer.rendered as [string, string];
    expect(ruHtml).toContain("Акт приёмки выполненных работ");
    expect(ruHtml).toContain("Fără TVA (conform p.16 art.103 din CF RM)");
    expect(ruHtml).toMatch(/2\s000,00/u);
    expect(ruHtml).toContain(sr.number!);
    expect(comHtml).toContain("Act de recepție");
    expect(comHtml).toContain("TVA 20");
    expect(comHtml).toMatch(/1\s200,00/u);

    const detail = await getStatement(db, accountant, { statementId: sr.id });
    expect(detail.current.pdfFileId).toEqual(expect.any(String));
    const { rows: files } = await db.execute<{ owner_module: string; mime_type: string }>(sql`
      SELECT owner_module, mime_type FROM documents.file WHERE id = ${detail.current.pdfFileId}`);
    expect(files[0]).toEqual({ owner_module: "billing", mime_type: "application/pdf" });
    expect(
      await renderStatementPdf(db, pdfActor, { storage, renderer }, { versionId: newId() }),
    ).toBe("not_found");

    // The CRM preview opens the PDF in place; the plain download stays an attachment.
    const fileId = detail.current.pdfFileId!;
    const access = { billing: "billing.read" } as const;
    const preview = new URL(
      (await fileDownloadUrl(db, pdfActor, storage, { fileId }, access, { preview: true })).url,
    );
    expect(preview.searchParams.get("disposition")).toMatch(/^inline;/);
    const download = new URL(
      (await fileDownloadUrl(db, pdfActor, storage, { fileId }, access)).url,
    );
    expect(download.searchParams.get("disposition")).toMatch(/^attachment;/);

    // All of the month's PDFs, for the ZIP: by number, named with the client.
    const all = await monthStatementPdfs(db, pdfActor, { storage }, { month: "2026-06" });
    expect(all.count).toBe(2);
    const got: { name: string; bytes: Uint8Array }[] = [];
    for await (const f of all.files) got.push(f);
    expect(got.map((f) => f.name)).toEqual(
      [sr, sc]
        .map((x) => x.number!)
        .sort()
        .map((n) => expect.stringMatching(new RegExp(`^${n}-v1 .+\\.pdf$`))),
    );
    expect(got.every((f) => f.bytes.byteLength > 0)).toBe(true);
    const { rows: audits } = await db.execute<{ entity_id: string }>(sql`
      SELECT entity_id FROM audit.audit_log WHERE action = 'billing.statement.export_pdfs'`);
    expect(audits.map((a) => a.entity_id)).toEqual(["2026-06"]);
    await expect(
      monthStatementPdfs(db, pdfActor, { storage }, { month: "2026-13" }),
    ).rejects.toBeTruthy();
    await expect(
      monthStatementPdfs(
        db,
        systemActor("worker:other", [], { requestId: newId() }),
        { storage },
        { month: "2026-06" },
      ),
    ).rejects.toBeTruthy();
  });
});
