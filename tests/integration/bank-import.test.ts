import { readFileSync } from "node:fs";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { fincombankXml } from "../../src/integrations/bankfeed/file/fincombank-xml";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  archiveBankAccount,
  commitBankImport,
  createBankAccount,
  getBankImport,
  failStaleBankImports,
  ingestBankImport,
  listBankImports,
  requestBankImportCommit,
  startBankImport,
} from "../../src/modules/bank";
import { systemActor, type UserActor } from "../../src/platform/actor";
import { commitBankImportHandler } from "../../src/worker/handlers/bank";
import { ibanCheckDigits } from "../../src/platform/iban";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * M3 phase 4 (plan row 4, acceptance 1): statement import end to end against
 * real Postgres, with the anonymized FinComBank week as the file.
 */
const FIXTURE = readFileSync(join(__dirname, "../fixtures/bank/fincombank-week.xml"), "latin1");
const OUR_IBAN = /IBAN_A="([A-Z0-9]+)"/.exec(FIXTURE)![1]!;
const parsers = [fincombankXml];
const bytes = (text: string) => new Uint8Array(Buffer.from(text, "latin1"));

const rowsOf = (text: string) => text.match(/^\s*<ROW .*\/>$/gm)!;
/** The same statement with only some of its lines and, optionally, extra ones. */
function withRows(rows: readonly string[]) {
  const head = FIXTURE.slice(0, FIXTURE.indexOf("<ROW "));
  return `${head.trimEnd()}\n${rows.join("\n")}\n</ROWDATA>\n`;
}
/** A copy of a line with a new bank id, so it counts as a new line. */
const fresh = (row: string, prefix: string) =>
  row.replace(/DOCUMENTID="(\d+)"/, `DOCUMENTID="${prefix}$1"`);

describeWithDb("bank statement import", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  let reader: UserActor;
  const storage = createFakeStorage();
  const worker = () => systemActor("worker:bank.import", ["bank.import"], { requestId: newId() });

  async function importFile(text: string) {
    const { importId } = await startBankImport(db, accountant, storage, {
      originalName: "extras.xml",
      bytes: bytes(text),
    });
    const outcome = await ingestBankImport(db, worker(), storage, parsers, { importId });
    return { importId, outcome };
  }

  async function commit(importId: string) {
    await requestBankImportCommit(db, accountant, { importId });
    return commitBankImport(db, accountant, storage, parsers, { importId });
  }

  const lineCount = async () =>
    Number(
      (await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM bank.bank_transaction`))
        .rows[0]!.n,
    );

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    const user = await createUser(db, { role: "accounting" });
    accountant = {
      kind: "user",
      userId: user,
      role: "accounting",
      permissions: new Set(["bank.read", "bank.import", "bank.settings.write"]),
      requestId: newId(),
    };
    reader = { ...accountant, permissions: new Set(["bank.read"]) };
    await createBankAccount(db, accountant, { iban: OUR_IBAN, label: "FinComBank MDL" });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("imports a week: parse, check totals, commit on the user's behalf, audited", async () => {
    const { importId, outcome } = await importFile(FIXTURE);
    expect(outcome).toBe("parsed");
    const parsed = await getBankImport(db, reader, importId);
    expect(parsed).toMatchObject({
      status: "parsed",
      format: "fincombank_xml",
      accountIban: OUR_IBAN,
      statementFrom: "2026-12-07",
      statementTo: "2026-12-11",
      creditCount: 67,
      debitCount: 21,
      newCount: 88,
      duplicateCount: 0,
    });
    expect(parsed.preview?.lines).toHaveLength(88);
    expect(parsed.preview?.lines[0]).not.toHaveProperty("raw");
    expect(await lineCount()).toBe(0);

    await expect(commit(importId)).resolves.toBe("committed");
    expect(await getBankImport(db, reader, importId)).toMatchObject({
      status: "committed",
      newCount: 88,
      duplicateCount: 0,
    });
    const { rows } = await db.execute<{ status: string; n: string; credit: string }>(sql`
      SELECT status, count(*) AS n, sum(amount_bani) FILTER (WHERE direction = 'credit') AS credit
      FROM bank.bank_transaction GROUP BY status`);
    expect(rows).toEqual([
      { status: "unmatched", n: "88", credit: String(parsed.creditTotalBani) },
    ]);
    const audit = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${importId} ORDER BY occurred_at`);
    expect(audit.rows.map((r) => r.action)).toEqual([
      "bank.import.upload",
      "bank.import.parse",
      "bank.import.commit_request",
      "bank.import.commit",
    ]);
    const events = await db.execute<{ event_type: string }>(sql`
      SELECT event_type FROM platform.outbox WHERE aggregate_id = ${importId} ORDER BY id`);
    expect(events.rows.map((r) => r.event_type)).toEqual([
      "bank.import.requested.v1",
      "bank.import.commit_requested.v1",
      "bank.transaction.ingested.v1",
    ]);
    // Asking again does nothing.
    await expect(commitBankImport(db, accountant, storage, parsers, { importId })).resolves.toBe(
      "skipped",
    );
  });

  it("refuses the same file twice and adds only new lines from an overlapping one", async () => {
    await expect(
      startBankImport(db, accountant, storage, { originalName: "a.xml", bytes: bytes(FIXTURE) }),
    ).rejects.toMatchObject({ code: "duplicate_file" });

    const rows = rowsOf(FIXTURE);
    const { importId, outcome } = await importFile(
      withRows([...rows.slice(0, 30), fresh(rows[0]!, "9")]),
    );
    expect(outcome).toBe("parsed");
    const parsed = await getBankImport(db, reader, importId);
    expect(parsed).toMatchObject({ newCount: 1, duplicateCount: 30 });
    expect(parsed.preview?.lines.at(-1)).toMatchObject({ duplicate: false });
    expect(parsed.preview?.lines[0]).toMatchObject({ duplicate: true });
    await commit(importId);
    expect(await lineCount()).toBe(89);
  });

  it("fails a foreign account, a bad line and an archived account, writing no line", async () => {
    const before = await lineCount();
    const bban = OUR_IBAN.slice(4, 6) + "1".repeat(18);
    const foreign = `MD${ibanCheckDigits("MD", bban)}${bban}`;
    const other = await importFile(FIXTURE.replaceAll(OUR_IBAN, foreign));
    expect(other.outcome).toBe("failed");
    expect(await getBankImport(db, reader, other.importId)).toMatchObject({
      errorCode: "unknown_bank_account",
    });

    const rows = rowsOf(FIXTURE);
    const bad = rows[2]!.replace(/AMOUNT="\d+"/, 'AMOUNT="12.5"');
    const broken = await importFile(withRows([rows[0]!, rows[1]!, bad]));
    expect(await getBankImport(db, reader, broken.importId)).toMatchObject({
      status: "failed",
      errorCode: "statement_invalid",
      errorDetail: { row: 3, field: "AMOUNT" },
    });

    // Parsed while the account was open, archived before the commit.
    const late = await importFile(withRows([fresh(rows[5]!, "8")]));
    await requestBankImportCommit(db, accountant, { importId: late.importId });
    const { id: accountId } = (
      await db.execute<{ id: string }>(
        sql`SELECT id FROM bank.bank_account WHERE iban = ${OUR_IBAN}`,
      )
    ).rows[0]!;
    await archiveBankAccount(db, accountant, { id: accountId });
    await expect(
      commitBankImport(db, accountant, storage, parsers, { importId: late.importId }),
    ).rejects.toMatchObject({ code: "bank_account_archived" });
    expect(await lineCount()).toBe(before);

    const archived = await importFile(withRows([fresh(rows[6]!, "7")]));
    expect(await getBankImport(db, reader, archived.importId)).toMatchObject({
      errorCode: "bank_account_archived",
    });
  });

  it("fails the commit job, writing nothing, when the user no longer may import", async () => {
    const rows = rowsOf(FIXTURE);
    // The account is archived by now (test above), so the parse would refuse this file:
    // move the import to parsed by hand and test only the commit job.
    const { importId } = await startBankImport(db, accountant, storage, {
      originalName: "late.xml",
      bytes: bytes(withRows([fresh(rows[9]!, "6")])),
    });
    await db.execute(sql`UPDATE bank.bank_import SET status = 'parsing' WHERE id = ${importId}`);
    await db.execute(sql`UPDATE bank.bank_import SET status = 'parsed' WHERE id = ${importId}`);
    await requestBankImportCommit(db, accountant, { importId });
    const servicing = await createUser(db, { role: "servicing" });
    const job = commitBankImportHandler(db, { storage, parsers }, 2);
    const before = await lineCount();
    await expect(
      job({ data: { eventId: newId(), payload: { importId, userId: servicing } }, retryCount: 0 }),
    ).resolves.toBe("failed");
    expect(await getBankImport(db, reader, importId)).toMatchObject({
      status: "failed",
      errorCode: "forbidden",
    });
    expect(await lineCount()).toBe(before);
  });

  it("keeps one live import per file and fails imports whose job was lost, audited", async () => {
    const first = (await listBankImports(db, reader)).find((i) => i.status === "committed");
    const { rows } = await db.execute<{ file_id: string; file_sha256: string }>(sql`
      SELECT file_id, file_sha256 FROM bank.bank_import WHERE id = ${first!.id}`);
    // A second live row for the same bytes (two uploads at once) is refused by the index.
    await expect(
      db.execute(sql`
        INSERT INTO bank.bank_import (id, file_id, file_sha256, created_by)
        VALUES (${newId()}, ${rows[0]!.file_id}, ${rows[0]!.file_sha256}, ${accountant.userId})`),
    ).rejects.toMatchObject({ cause: { code: "23505" } });

    const stuck = newId();
    await db.execute(sql`
      INSERT INTO bank.bank_import (id, file_id, file_sha256, created_by, updated_at)
      VALUES (${stuck}, ${rows[0]!.file_id}, ${"f".repeat(64)}, ${accountant.userId}, now() - interval '1 hour')`);
    await db.execute(
      sql`UPDATE bank.bank_import SET status = 'parsing', updated_at = now() - interval '1 hour' WHERE id = ${stuck}`,
    );
    await expect(failStaleBankImports(db, worker())).resolves.toBe(1);
    expect(await getBankImport(db, reader, stuck)).toMatchObject({
      status: "failed",
      errorCode: "job_lost",
    });
    const audit = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${stuck}`);
    expect(audit.rows.map((r) => r.action)).toEqual(["bank.import.fail"]);
    await expect(failStaleBankImports(db, worker())).resolves.toBe(0);
  });

  it("needs bank.import to upload or commit, and bank.read to look", async () => {
    await expect(
      startBankImport(db, reader, storage, { originalName: "a.xml", bytes: bytes("<x/>") }),
    ).rejects.toBeInstanceOf(Forbidden);
    const [first] = await listBankImports(db, reader);
    await expect(
      requestBankImportCommit(db, reader, { importId: first!.id }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      commitBankImport(db, reader, storage, parsers, { importId: first!.id }),
    ).rejects.toBeInstanceOf(Forbidden);
    const nobody = { ...reader, permissions: new Set<never>() };
    await expect(listBankImports(db, nobody)).rejects.toBeInstanceOf(Forbidden);
    await expect(getBankImport(db, reader, newId())).rejects.toMatchObject({ status: 404 });
  });
});
