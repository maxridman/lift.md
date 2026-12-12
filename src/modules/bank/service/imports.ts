import { createHash } from "node:crypto";

import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ObjectStorage, readStoredFile, storeFile } from "@/modules/documents";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import {
  type BankImportRow,
  insertImport,
  insertTransactions,
  selectAccountByIban,
  selectImport,
  selectImportPage,
  selectKnownHashes,
  selectLiveImportBySha,
  selectStaleImportIds,
  transitionImport,
} from "../db/imports";
import { dedupHash, summarizeStatement } from "../engine/dedup";
import type {
  NormalizedBankTransaction,
  ParsedStatement,
  StatementFileError,
  StatementFileParser,
} from "../ports";

/**
 * Statement imports (M3 phase 4, ADR-057, docs/API.md "Bank"). Upload stores
 * the file and queues a parse; the worker reads it, refuses it whole on any
 * bad line, finds our account by IBAN and marks lines already known; the
 * accountant compares the totals with the bank and asks for a commit; the
 * commit runs on their behalf, parses the stored file again and inserts only
 * new lines (`ON CONFLICT DO NOTHING` on the dedup hash and the bank's id),
 * under a share lock on the account so an archive cannot slip in between.
 * A failed import is final: the file is uploaded again as a new import.
 */
const READ = "bank.read" as const;
const IMPORT = "bank.import" as const;

export const BANK_IMPORT_REQUESTED = "bank.import.requested.v1";
export const BANK_IMPORT_COMMIT_REQUESTED = "bank.import.commit_requested.v1";
export const BANK_TRANSACTIONS_INGESTED = "bank.transaction.ingested.v1";
export const INGEST_SUBSCRIBER = "bank.ingest-file";
export const COMMIT_IMPORT_SUBSCRIBER = "bank.commit-import";

/** The parser's own limits (5 MB, 5,000 lines) apply as well. */
export const BANK_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

export interface BankImportDeps {
  now?: () => Date;
}

const importIdSchema = z.object({ importId: z.uuid() });

export type ImportFailureCode =
  | StatementFileError["code"]
  | "unknown_bank_account"
  | "bank_account_archived"
  | "user_inactive"
  | "ingest_failed"
  | "commit_failed"
  | "job_lost";

export async function startBankImport(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: { originalName: string; bytes: Uint8Array },
  deps: BankImportDeps = {},
): Promise<{ importId: string }> {
  authorize(ctx, IMPORT);
  const by = actingUser(ctx, IMPORT);
  const sha256 = createHash("sha256").update(input.bytes).digest("hex");
  // The same bytes again add nothing: say so before storing a second copy.
  if (await selectLiveImportBySha(db, sha256)) throw new Conflict("duplicate_file");
  const stored = await storeFile(
    db,
    ctx,
    storage,
    {
      ownerModule: "bank",
      permission: IMPORT,
      originalName: input.originalName,
      bytes: input.bytes,
      allowedTypes: ["xml"],
      maxBytes: BANK_IMPORT_MAX_BYTES,
    },
    deps,
  );
  const importId = newId();
  try {
    await db.transaction(async (tx) => {
      await insertImport(tx, {
        id: importId,
        fileId: stored.fileId,
        fileSha256: stored.sha256,
        status: "queued",
        createdBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "bank.import.upload",
        entityType: "bank_import",
        entityId: importId,
        after: { fileId: stored.fileId, sha256: stored.sha256, sizeBytes: stored.sizeBytes },
      });
      await emit(tx, ctx, {
        type: BANK_IMPORT_REQUESTED,
        aggregateType: "bank_import",
        aggregateId: importId,
        payload: { importId },
      });
    });
  } catch (error) {
    // Two uploads of the same bytes at once: the partial unique index keeps one.
    if (postgresError(error)?.code === "23505") throw new Conflict("duplicate_file");
    throw error;
  }
  return { importId };
}

type Read = { ok: true; statement: ParsedStatement } | { ok: false; error: StatementFileError };

async function readAndParse(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  parsers: readonly StatementFileParser[],
  row: BankImportRow,
): Promise<Read> {
  const file = await readStoredFile(db, ctx, storage, {
    fileId: row.fileId,
    ownerModule: "bank",
    permission: IMPORT,
    maxBytes: BANK_IMPORT_MAX_BYTES,
  });
  const parser = parsers.find((p) => p.detect(file.bytes));
  if (!parser) return { ok: false, error: { code: "unsupported_format" } };
  return parser.parse(file.bytes);
}

/** What the accountant checks before committing; no `raw`, money as strings. */
export interface ImportPreview {
  warnings: string[];
  days: { day: string; creditBani: string; debitBani: string; count: number }[];
  lines: {
    bookingDate: string;
    direction: "credit" | "debit";
    amountBani: string;
    documentNumber: string | null;
    counterpartyName: string | null;
    counterpartyIban: string | null;
    counterpartyIdno: string | null;
    purpose: string | null;
    duplicate: boolean;
  }[];
}

function preview(
  statement: ParsedStatement,
  hashes: readonly string[],
  known: ReadonlySet<string>,
): ImportPreview {
  return {
    warnings: statement.warnings.slice(0, 50),
    days: summarizeStatement(statement.transactions).days.map((d) => ({
      day: d.day,
      creditBani: d.creditBani.toString(),
      debitBani: d.debitBani.toString(),
      count: d.count,
    })),
    lines: statement.transactions.map((t, i) => ({
      bookingDate: t.bookingDate,
      direction: t.direction,
      amountBani: t.amountBani.toString(),
      documentNumber: t.documentNumber ?? null,
      counterpartyName: t.counterpartyName ?? null,
      counterpartyIban: t.counterpartyIban ?? null,
      counterpartyIdno: t.counterpartyIdno ?? null,
      purpose: t.purpose ?? null,
      duplicate: known.has(hashes[i]!),
    })),
  };
}

/**
 * Worker: parse, find the account, mark known lines, write the preview.
 * Writes no bank line. A refused file fails the import with the parser's code
 * and the first bad row and field.
 */
export async function ingestBankImport(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  parsers: readonly StatementFileParser[],
  input: z.input<typeof importIdSchema>,
): Promise<"parsed" | "failed" | "skipped"> {
  authorize(ctx, IMPORT);
  const { importId } = importIdSchema.parse(input);
  const row = await selectImport(db, importId);
  if (!row) throw new NotFound();
  // A retry after a crash finds it in parsing and starts again (parsing writes nothing).
  if (row.status !== "queued" && row.status !== "parsing") return "skipped";
  if (!(await transitionImport(db, importId, row.status, { status: "parsing" }))) return "skipped";

  const fail = async (code: ImportFailureCode, detail: Record<string, unknown> | null = null) => {
    await db.transaction(async (tx) => {
      if (
        await transitionImport(tx, importId, "parsing", {
          status: "failed",
          errorCode: code,
          errorDetail: detail,
        })
      ) {
        await recordAudit(tx, ctx, {
          action: "bank.import.fail",
          entityType: "bank_import",
          entityId: importId,
          after: { errorCode: code, ...detail },
        });
      }
    });
    return "failed" as const;
  };
  const read = await readAndParse(db, ctx, storage, parsers, row);
  if (!read.ok) {
    const { code, ...where } = read.error;
    return fail(code, Object.keys(where).length ? where : null);
  }
  const { statement } = read;
  const account = await selectAccountByIban(db, statement.accountIban);
  if (!account) return fail("unknown_bank_account");
  if (account.archivedAt) return fail("bank_account_archived");

  const hashes = statement.transactions.map((t) => dedupHash(statement.accountIban, t));
  const known = await selectKnownHashes(db, hashes);
  const summary = summarizeStatement(statement.transactions);
  const duplicates = hashes.filter((h) => known.has(h)).length;
  const parsed = {
    status: "parsed",
    format: statement.format,
    bankAccountId: account.id,
    statementFrom: statement.from,
    statementTo: statement.to,
    openingBani: statement.openingBani,
    closingBani: statement.closingBani,
    creditTotalBani: summary.creditTotalBani,
    debitTotalBani: summary.debitTotalBani,
    creditCount: summary.creditCount,
    debitCount: summary.debitCount,
    newCount: hashes.length - duplicates,
    duplicateCount: duplicates,
    preview: preview(statement, hashes, known),
  } as const;
  await db.transaction(async (tx) => {
    if (!(await transitionImport(tx, importId, "parsing", parsed))) return;
    await recordAudit(tx, ctx, {
      action: "bank.import.parse",
      entityType: "bank_import",
      entityId: importId,
      after: {
        bankAccountId: account.id,
        from: statement.from,
        to: statement.to,
        newCount: parsed.newCount,
        duplicateCount: duplicates,
      },
    });
  });
  return "parsed";
}

/** Asks the worker to add the new lines, on the caller's behalf. */
export async function requestBankImportCommit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof importIdSchema>,
): Promise<void> {
  authorize(ctx, IMPORT);
  const { importId } = importIdSchema.parse(input);
  const by = actingUser(ctx, IMPORT);
  await db.transaction(async (tx) => {
    const row = await selectImport(tx, importId, { lock: true });
    if (!row) throw new NotFound();
    if (row.status !== "parsed") throw new Conflict("import_not_ready");
    await transitionImport(tx, importId, "parsed", { status: "committing" });
    await recordAudit(tx, ctx, {
      action: "bank.import.commit_request",
      entityType: "bank_import",
      entityId: importId,
      after: { newCount: row.newCount, duplicateCount: row.duplicateCount },
    });
    await emit(tx, ctx, {
      type: BANK_IMPORT_COMMIT_REQUESTED,
      aggregateType: "bank_import",
      aggregateId: importId,
      payload: { importId, userId: by },
    });
  });
}

function toRow(t: NormalizedBankTransaction, hash: string, accountId: string, importId: string) {
  return {
    id: newId(),
    bankAccountId: accountId,
    importId,
    source: "file",
    externalId: t.externalId ?? null,
    documentNumber: t.documentNumber ?? null,
    bookingDate: t.bookingDate,
    bookedAt: t.bookedAt ?? null,
    valueDate: t.valueDate ?? null,
    direction: t.direction,
    amountBani: t.amountBani,
    currency: t.currency,
    counterpartyName: t.counterpartyName ?? null,
    counterpartyIban: t.counterpartyIban ?? null,
    counterpartyBic: t.counterpartyBic ?? null,
    counterpartyIdno: t.counterpartyIdno ?? null,
    purpose: t.purpose ?? null,
    raw: t.raw,
    dedupHash: hash,
  };
}

/**
 * Worker, on the requesting user's behalf (their permissions as they are
 * now): inserts the statement's new lines in one transaction. A refusal
 * (permission, archived account, file now unreadable) throws a DomainError;
 * the job turns it into a failed import and nothing is written.
 */
export async function commitBankImport(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  parsers: readonly StatementFileParser[],
  input: z.input<typeof importIdSchema>,
  deps: BankImportDeps = {},
): Promise<"committed" | "skipped"> {
  authorize(ctx, IMPORT);
  const { importId } = importIdSchema.parse(input);
  const by = actingUser(ctx, IMPORT);
  const row = await selectImport(db, importId);
  if (!row) throw new NotFound();
  if (row.status !== "committing") return "skipped";
  const read = await readAndParse(db, ctx, storage, parsers, row);
  if (!read.ok) throw new Conflict(read.error.code);
  const { statement } = read;

  return db.transaction(async (tx) => {
    const locked = await selectImport(tx, importId, { lock: true });
    if (locked?.status !== "committing") return "skipped" as const;
    const account = await selectAccountByIban(tx, statement.accountIban, { share: true });
    if (!account || account.id !== locked.bankAccountId) throw new Conflict("unknown_bank_account");
    if (account.archivedAt) throw new Conflict("bank_account_archived");

    const rows = statement.transactions.map((t) =>
      toRow(t, dedupHash(statement.accountIban, t), account.id, importId),
    );
    const ids = await insertTransactions(tx, rows);
    await transitionImport(tx, importId, "committing", {
      status: "committed",
      newCount: ids.length,
      duplicateCount: rows.length - ids.length,
      committedBy: by,
      committedAt: (deps.now ?? (() => new Date()))(),
    });
    await recordAudit(tx, ctx, {
      action: "bank.import.commit",
      entityType: "bank_import",
      entityId: importId,
      after: { newCount: ids.length, duplicateCount: rows.length - ids.length },
    });
    if (ids.length > 0) {
      await emit(tx, ctx, {
        type: BANK_TRANSACTIONS_INGESTED,
        aggregateType: "bank_import",
        aggregateId: importId,
        payload: { importId, userId: by },
      });
    }
    return "committed" as const;
  });
}

/**
 * Worker bookkeeping: an ingest or commit that can't succeed fails the
 * import with a reason (nothing was written). A final import is left alone.
 */
export async function failBankImport(
  db: Db,
  ctx: ActorContext,
  importId: string,
  code: string,
): Promise<boolean> {
  authorize(ctx, IMPORT);
  const errorCode = code.slice(0, 60);
  return db.transaction(async (tx) => {
    for (const from of ["queued", "parsing", "committing"] as const) {
      if (await transitionImport(tx, importId, from, { status: "failed", errorCode })) {
        await recordAudit(tx, ctx, {
          action: "bank.import.fail",
          entityType: "bank_import",
          entityId: importId,
          after: { errorCode, from },
        });
        return true;
      }
    }
    return false;
  });
}

/** Worker sweep: imports untouched for 30 minutes while "working" lost their job; fail them. */
export async function failStaleBankImports(
  db: Db,
  ctx: ActorContext,
  deps: BankImportDeps = {},
): Promise<number> {
  authorize(ctx, IMPORT);
  const now = (deps.now ?? (() => new Date()))();
  const ids = await selectStaleImportIds(db, new Date(now.getTime() - 30 * 60_000));
  let failed = 0;
  for (const id of ids) if (await failBankImport(db, ctx, id, "job_lost")) failed += 1;
  return failed;
}

// ---------- queries ----------

export interface BankImportView {
  id: string;
  status: string;
  format: string | null;
  accountLabel: string | null;
  accountIban: string | null;
  statementFrom: string | null;
  statementTo: string | null;
  creditTotalBani: bigint | null;
  debitTotalBani: bigint | null;
  creditCount: number | null;
  debitCount: number | null;
  newCount: number | null;
  duplicateCount: number | null;
  errorCode: string | null;
  errorDetail: { row?: number; field?: string } | null;
  createdAt: Date;
  committedAt: Date | null;
}

type PageRow = Awaited<ReturnType<typeof selectImportPage>>[number];

function view({ import: r, accountLabel, accountIban }: PageRow): BankImportView {
  return {
    id: r.id,
    status: r.status,
    format: r.format,
    accountLabel,
    accountIban,
    statementFrom: r.statementFrom,
    statementTo: r.statementTo,
    creditTotalBani: r.creditTotalBani,
    debitTotalBani: r.debitTotalBani,
    creditCount: r.creditCount,
    debitCount: r.debitCount,
    newCount: r.newCount,
    duplicateCount: r.duplicateCount,
    errorCode: r.errorCode,
    errorDetail: r.errorDetail as BankImportView["errorDetail"],
    createdAt: r.createdAt,
    committedAt: r.committedAt,
  };
}

export async function listBankImports(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<BankImportView[]> {
  authorize(ctx, READ);
  return (await selectImportPage(db, { limit: 50 })).map(view);
}

export async function getBankImport(
  db: DbExecutor,
  ctx: ActorContext,
  importId: string,
): Promise<BankImportView & { preview: ImportPreview | null }> {
  authorize(ctx, READ);
  if (!z.uuid().safeParse(importId).success) throw new NotFound();
  const [row] = await selectImportPage(db, { id: importId, limit: 1 });
  if (!row) throw new NotFound();
  return { ...view(row), preview: (row.import.preview as ImportPreview | null) ?? null };
}
