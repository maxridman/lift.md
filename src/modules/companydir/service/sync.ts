/**
 * Weekly import of the ASP company register (plan steps 4, ADR-046). Reads
 * the file once, front to back, and applies it in one transaction: a file
 * that fails a check (sheets, headers, snapshot date, row count) changes
 * nothing. Unchanged rows only move `last_seen_snapshot`.
 */
import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import {
  isLostWorkbookPart,
  type SheetRow,
  SpreadsheetLimitError,
  SpreadsheetZipError,
  type StreamLimits,
  streamWorkbook,
} from "@/platform/spreadsheet";

import {
  type ChangeInsert,
  claimSnapshotForRetry,
  type CompanyInsert,
  closeRoles,
  companiesByKeys,
  type ExistingCompany,
  findSnapshotBySha,
  insertChanges,
  insertCompanies,
  insertRoles,
  insertSnapshot,
  lastAppliedSnapshot,
  lastDownloadedSnapshot,
  markDuplicateKeys,
  markMissingRemoved,
  openRolesOf,
  replaceActivities,
  replaceActivityCodes,
  type RoleInsert,
  touchCompanies,
  updateCompany,
  updateSnapshot,
} from "../db/sync";
import {
  type ActivityCodeRow,
  cellText,
  lookupColumns,
  mapHeaders,
  parseSnapshotTitle,
  toActivityCode,
} from "../engine/parse";
import {
  type CompanyRecord,
  type HeaderIndex,
  type RowWarning,
  toCompanyRecord,
} from "../engine/row";
import type { RegisterFileInfo, RegisterSource } from "../ports";

export const SNAPSHOT_APPLIED = "companydir.snapshot.applied.v1";

const PERMISSION = "companydir.sync";
const BATCH = 1_000;
/**
 * The register file is ~39 MB zipped and well under 1 GB unzipped; its zip
 * is checked against these before anything is parsed (docs/SECURITY.md).
 */
const LIMITS: StreamLimits = {
  maxRows: 600_000,
  maxColumns: 40,
  maxSheets: 10,
  maxCellChars: 32_767,
  zip: {
    maxEntries: 1_000,
    maxTotalBytes: 1.5 * 1024 * 1024 * 1024,
    maxRatio: 100,
    ratioFloor: 1024 * 1024,
  },
};
/** The two activity lookup sheets hold a few thousand codes. */
const MAX_LOOKUPS = 50_000;

export type RejectReason =
  | "missing_sheet"
  | "missing_headers"
  | "no_snapshot_date"
  | "not_newer"
  | "row_count"
  | "too_large"
  | "unreadable";

/**
 * A run with no progress write or heartbeat for this long is taken to have
 * died with its worker (ADR-062): its run is failed, its snapshot retried.
 */
export const STALE_RUN_MS = 15 * 60 * 1000;

/** A file the import refuses; nothing was written but the snapshot row. */
export class SyncRejected extends Error {
  constructor(
    readonly reason: RejectReason,
    readonly detail?: string,
  ) {
    super(`register file rejected: ${reason}${detail ? ` (${detail})` : ""}`);
  }
}

export interface ImportFile {
  path: string;
  sha256: string;
  source: RegisterFileInfo | null;
  /** The stored upload (documents) the file came from, for trigger `upload`. */
  fileId?: string;
}

/**
 * Where an import reports how far it got (service/runs.ts writes it to the
 * run row, throttled, on its own connection). Calls never wait on the
 * database, so a slow write can't hold the import's transaction.
 */
export interface SyncProgress {
  phase(phase: "checking" | "downloading" | "reading" | "applying"): void;
  snapshot(snapshotId: string): void;
  bytes(done: number, total: number | null): void;
  rows(read: number, applied: number): void;
}

/** The register page could not be read or the file not downloaded. */
export class SourceFailed extends Error {
  constructor(readonly detail: string) {
    super(`register download failed: ${detail}`);
  }
}

export interface SyncReport {
  snapshotId: string | null;
  outcome: "applied" | "unchanged" | "rejected";
  snapshotDate?: string;
  rowsTotal?: number;
  rowsNew?: number;
  rowsChanged?: number;
  rowsRemoved?: number;
  warnings?: Record<string, number>;
  rejectReason?: RejectReason;
  /** What failed the check, e.g. "30 rows, last file 42" (counts and names, no register data). */
  rejectDetail?: string;
}

const READ_ATTEMPTS = 3;

/** The reader lost the workbook part mid-file; becomes `unreadable` after the last read. */
class LostWorkbookPart extends SyncRejected {
  constructor(cause: Error) {
    super("unreadable", cause.message.slice(0, 200));
  }
}

export interface SyncOptions {
  /** Largest allowed change in the row count against the last applied file, in percent. */
  maxRowChangePct?: number;
  now?: () => Date;
  progress?: SyncProgress;
}

export function sha256File(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

const SHEET_COMPANY = "company";
const isLookupSheet = (name: string) =>
  cellText(name)?.toLowerCase().startsWith("clasificare") ?? false;
const isLicensedSheet = (name: string) => /^clasificare\s+licen/i.test(name.trim());

/**
 * Imports one register file. A file already applied, unchanged or rejected
 * (or being imported right now) reports "unchanged". A file whose import
 * failed, or stopped `running` over STALE_RUN_MS ago, is imported again in
 * the same snapshot row (its sha256 is unique).
 */
export async function importRegisterFile(
  db: Db,
  ctx: ActorContext,
  file: ImportFile,
  options: SyncOptions = {},
): Promise<SyncReport> {
  authorize(ctx, PERMISSION);
  const now = options.now ?? (() => new Date());
  const start = {
    source: file.source,
    startedBy: ctx.kind === "user" ? ctx.userId : (ctx.onBehalfOf ?? null),
    startedAt: now(),
  };
  const seen = await findSnapshotBySha(db, file.sha256);
  let snapshotId: string;
  if (seen) {
    const staleBefore = new Date(start.startedAt.getTime() - STALE_RUN_MS);
    const retry = await claimSnapshotForRetry(db, seen.id, staleBefore, start);
    if (!retry) return { snapshotId: seen.id, outcome: "unchanged" };
    snapshotId = seen.id;
  } else {
    snapshotId = newId();
    await insertSnapshot(db, {
      id: snapshotId,
      fileSha256: file.sha256,
      fileId: file.fileId ?? null,
      ...start,
    });
  }
  options.progress?.snapshot(snapshotId);
  options.progress?.phase("reading");

  try {
    // ExcelJS's streaming reader now and then loses xl/workbook.xml after a
    // sheet was already handed out (seen in CI on a 10 KB upload), too late
    // for the reader's own retry. The transaction rolled back, so read the
    // whole file again in a fresh one (at most READ_ATTEMPTS reads).
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await db.transaction((tx) => applyFile(tx, ctx, file, snapshotId, options));
      } catch (error) {
        if (!(error instanceof LostWorkbookPart) || attempt >= READ_ATTEMPTS) throw error;
        options.progress?.rows(0, 0);
      }
    }
  } catch (error) {
    const rejected = error instanceof SyncRejected;
    await updateSnapshot(db, snapshotId, {
      outcome: rejected ? "rejected" : "failed",
      rejectReason: rejected
        ? error.reason + (error.detail ? `: ${error.detail}` : "")
        : "internal_error",
      finishedAt: now(),
    });
    if (rejected) {
      return {
        snapshotId,
        outcome: "rejected",
        rejectReason: error.reason,
        ...(error.detail ? { rejectDetail: error.detail } : {}),
      };
    }
    throw error;
  }
}

/** True when the page points at the same file as the last download (no new download needed). */
export function sameFile(a: RegisterFileInfo, b: unknown): boolean {
  if (typeof b !== "object" || b === null) return false;
  const prev = b as Partial<RegisterFileInfo>;
  if (prev.url !== a.url) return false;
  if (a.etag && prev.etag) return a.etag === prev.etag;
  if (a.lastModified && prev.lastModified && a.contentLength !== null) {
    return a.lastModified === prev.lastModified && a.contentLength === prev.contentLength;
  }
  return false;
}

/**
 * The scheduled run: asks the source for the newest file, downloads it only
 * when it differs from the last download, imports it, and removes the
 * temporary copy whatever happens.
 */
export async function syncFromSource(
  db: Db,
  ctx: ActorContext,
  source: RegisterSource,
  deps: { tmpDir: string } & SyncOptions,
): Promise<SyncReport> {
  authorize(ctx, PERMISSION);
  deps.progress?.phase("checking");
  const info = await fromSource(() => source.latest());
  const now = deps.now ?? (() => new Date());
  const last = await lastDownloadedSnapshot(db, new Date(now().getTime() - STALE_RUN_MS));
  if (last && sameFile(info, last.source)) return { snapshotId: last.id, outcome: "unchanged" };
  const path = join(deps.tmpDir, `asp-register-${newId()}.xlsx`);
  try {
    deps.progress?.phase("downloading");
    deps.progress?.bytes(0, info.contentLength);
    const { sha256 } = await fromSource(() =>
      source.download(info, path, (done) => deps.progress?.bytes(done, info.contentLength)),
    );
    return await importRegisterFile(db, ctx, { path, sha256, source: info }, deps);
  } finally {
    await rm(path, { force: true });
  }
}

/** Errors of the source become SourceFailed with a short message (no register data). */
async function fromSource<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    throw new SourceFailed(message.replace(/\s+/g, " ").slice(0, 200));
  }
}

interface Counters {
  total: number;
  applied: number;
  created: number;
  changed: number;
  warnings: Record<string, number>;
  changedIdnos: Set<string>;
}

async function applyFile(
  tx: Tx,
  ctx: ActorContext,
  file: ImportFile,
  snapshotId: string,
  options: SyncOptions,
): Promise<SyncReport> {
  const now = options.now ?? (() => new Date());
  const previous = await lastAppliedSnapshot(tx);
  const firstLoad = previous === null;
  const counters: Counters = {
    total: 0,
    applied: 0,
    created: 0,
    changed: 0,
    warnings: {},
    changedIdnos: new Set(),
  };
  const keyCounts = new Map<string, number>();
  const duplicateKeys = new Set<string>();
  const lookups: ActivityCodeRow[] = [];
  const sheetsSeen = { company: false, unlicensed: false, licensed: false };
  let snapshotDate: string | null = null;

  let stream: AsyncGenerator<{ name: string; rows: AsyncIterable<SheetRow> }>;
  try {
    stream = streamWorkbook(file.path, LIMITS);
  } catch {
    throw new SyncRejected("unreadable");
  }

  try {
    for await (const sheet of stream) {
      const name = sheet.name.trim();
      if (name.toLowerCase() === SHEET_COMPANY) {
        sheetsSeen.company = true;
        snapshotDate = await readCompanySheet(sheet.rows, {
          tx,
          snapshotId,
          firstLoad,
          previousDate: previous?.snapshotDate ?? null,
          counters,
          keyCounts,
          duplicateKeys,
          now,
          progress: options.progress,
        });
      } else if (isLookupSheet(name)) {
        const licensed = isLicensedSheet(name);
        if (licensed) sheetsSeen.licensed = true;
        else sheetsSeen.unlicensed = true;
        let columns: ReturnType<typeof lookupColumns> | undefined;
        for await (const row of sheet.rows) {
          if (columns === undefined) {
            columns = lookupColumns(row.cells, licensed);
            if (columns === null) throw new SyncRejected("missing_headers", name);
            continue;
          }
          if (columns === null) continue;
          const entry = toActivityCode(row.cells, columns, licensed);
          if (entry) {
            if (lookups.length >= MAX_LOOKUPS) throw new SyncRejected("too_large", "lookups");
            lookups.push(entry);
          }
        }
      } else {
        for await (const row of sheet.rows) void row; // skip unknown sheets
      }
    }
  } catch (error) {
    if (error instanceof SyncRejected) throw error;
    if (error instanceof SpreadsheetZipError) {
      if (error.reason === "not_zip") throw new SyncRejected("unreadable", "not a zip");
      throw new SyncRejected("too_large", `zip ${error.reason}`);
    }
    if (error instanceof SpreadsheetLimitError) throw new SyncRejected("too_large", error.limit);
    if (isLostWorkbookPart(error)) throw new LostWorkbookPart(error as Error);
    throw new SyncRejected(
      "unreadable",
      error instanceof Error ? error.message.slice(0, 200) : undefined,
    );
  }

  if (!sheetsSeen.company || !sheetsSeen.unlicensed || !sheetsSeen.licensed) {
    const missing = Object.entries(sheetsSeen)
      .filter(([, seen]) => !seen)
      .map(([k]) => k)
      .join(",");
    throw new SyncRejected("missing_sheet", missing);
  }

  const maxPct = options.maxRowChangePct ?? 5;
  if (previous?.rowsTotal) {
    const changePct = (Math.abs(counters.total - previous.rowsTotal) * 100) / previous.rowsTotal;
    if (changePct > maxPct) {
      throw new SyncRejected(
        "row_count",
        `${counters.total} rows, last file ${previous.rowsTotal}`,
      );
    }
  }

  await markDuplicateKeys(tx, [...duplicateKeys]);
  const removed = await markMissingRemoved(tx, snapshotId);
  if (!firstLoad && removed.length > 0) {
    await insertChanges(
      tx,
      removed.map((r) => ({
        id: newId(),
        companyId: r.id,
        snapshotId,
        kind: "removed" as const,
        oldValue: { status: r.status },
        newValue: { status: "removed" },
      })),
    );
  }
  await replaceActivityCodes(tx, lookups);

  const report: SyncReport = {
    snapshotId,
    outcome: "applied",
    snapshotDate: snapshotDate ?? undefined,
    rowsTotal: counters.total,
    rowsNew: counters.created,
    rowsChanged: counters.changed,
    rowsRemoved: removed.length,
    warnings: counters.warnings,
  };
  await updateSnapshot(tx, snapshotId, {
    outcome: "applied",
    snapshotDate,
    rowsTotal: counters.total,
    rowsNew: counters.created,
    rowsChanged: counters.changed,
    rowsRemoved: removed.length,
    warnings: counters.warnings,
    finishedAt: now(),
  });
  await recordAudit(tx, ctx, {
    action: "companydir.snapshot.apply",
    entityType: "companydir_snapshot",
    entityId: snapshotId,
    after: {
      snapshotDate,
      rowsTotal: counters.total,
      rowsNew: counters.created,
      rowsChanged: counters.changed,
      rowsRemoved: removed.length,
    },
  });
  await emit(tx, ctx, {
    type: SNAPSHOT_APPLIED,
    aggregateType: "companydir_snapshot",
    aggregateId: snapshotId,
    payload: { snapshotId, snapshotDate, firstLoad },
  });
  return report;
}

interface SheetContext {
  tx: Tx;
  snapshotId: string;
  firstLoad: boolean;
  previousDate: string | null;
  counters: Counters;
  keyCounts: Map<string, number>;
  duplicateKeys: Set<string>;
  now: () => Date;
  progress?: SyncProgress;
}

/** Reads sheet `Company`: title row, header row, then data rows in batches. */
async function readCompanySheet(rows: AsyncIterable<SheetRow>, c: SheetContext): Promise<string> {
  let snapshotDate: string | null = null;
  let index: HeaderIndex | null = null;
  let batch: KeyedRecord[] = [];
  for await (const row of rows) {
    if (snapshotDate === null) {
      snapshotDate = parseSnapshotTitle(row.cells.find((cell) => cellText(cell) !== null));
      if (snapshotDate === null) throw new SyncRejected("no_snapshot_date");
      if (c.previousDate !== null && snapshotDate <= c.previousDate) {
        throw new SyncRejected("not_newer", `${snapshotDate} <= ${c.previousDate}`);
      }
      continue;
    }
    if (index === null) {
      const mapped = mapHeaders(row.cells);
      if (mapped.missing.length > 0)
        throw new SyncRejected("missing_headers", mapped.missing.join("; "));
      index = mapped.index as HeaderIndex;
      c.progress?.phase("applying");
      continue;
    }
    const result = toCompanyRecord(row.cells, index);
    if (result.kind === "blank") continue;
    if (result.kind === "no_name") {
      bump(c.counters.warnings, "no_name");
      continue;
    }
    c.counters.total += 1;
    for (const w of result.record.warnings) bump(c.counters.warnings, w);
    batch.push(withUniqueKey(result.record, c));
    if (batch.length >= BATCH) {
      await applyCounted(batch, c);
      batch = [];
    }
  }
  if (batch.length > 0) await applyCounted(batch, c);
  if (snapshotDate === null) throw new SyncRejected("no_snapshot_date");
  if (index === null) throw new SyncRejected("missing_headers");
  return snapshotDate;
}

async function applyCounted(batch: readonly KeyedRecord[], c: SheetContext): Promise<void> {
  c.progress?.rows(c.counters.total, c.counters.applied);
  await applyBatch(batch, c);
  c.counters.applied += batch.length;
  c.progress?.rows(c.counters.total, c.counters.applied);
}

function bump(
  counts: Record<string, number>,
  key: RowWarning | "no_name" | "duplicate_code",
): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/** The 2nd and later rows with one code get a suffix from their name and date. */
function withUniqueKey(
  record: CompanyRecord,
  c: SheetContext,
): CompanyRecord & { sourceKey: string } {
  const n = (c.keyCounts.get(record.baseKey) ?? 0) + 1;
  c.keyCounts.set(record.baseKey, n);
  if (n === 1) return { ...record, sourceKey: record.baseKey };
  c.duplicateKeys.add(record.baseKey);
  bump(c.counters.warnings, "duplicate_code");
  const suffix = createHash("sha256")
    .update(`${record.nameNorm}|${record.registeredOn ?? ""}|${n}`)
    .digest("hex")
    .slice(0, 8);
  const sourceKey = `${record.baseKey}#${suffix}`;
  c.duplicateKeys.add(sourceKey);
  return { ...record, sourceKey };
}

type KeyedRecord = CompanyRecord & { sourceKey: string };

function companyColumns(
  r: KeyedRecord,
): Omit<CompanyInsert, "id" | "firstSeenSnapshot" | "lastSeenSnapshot"> {
  return {
    sourceKey: r.sourceKey,
    idno: r.idno,
    idnoCheckOk: r.idnoCheckOk,
    legacyCode: r.legacyCode,
    name: r.name,
    nameNorm: r.nameNorm,
    legalForm: r.legalForm,
    address: r.address,
    cuatm: r.cuatm,
    registeredOn: r.registeredOn,
    liquidatedOn: r.liquidatedOn,
    status: r.status,
    leadersRaw: r.leadersRaw,
    foundersRaw: r.foundersRaw,
    warnings: r.warnings,
    rowHash: r.rowHash,
  };
}

const roleKey = (r: {
  kind: string;
  personName: string;
  roleText: string | null;
  shareBp: number | null;
}) => `${r.kind}\u0000${r.personName}\u0000${r.roleText ?? ""}\u0000${r.shareBp ?? ""}`;

function rolesOf(r: KeyedRecord, companyId: string, snapshotId: string): RoleInsert[] {
  return r.roles.map((role) => ({
    id: newId(),
    companyId,
    kind: role.kind,
    personName: role.personName,
    roleText: role.roleText,
    shareBp: role.shareBp,
    validFromSnapshot: snapshotId,
  }));
}

async function applyBatch(batch: readonly KeyedRecord[], c: SheetContext): Promise<void> {
  const existing = new Map<string, ExistingCompany>(
    (
      await companiesByKeys(
        c.tx,
        batch.map((r) => r.sourceKey),
      )
    ).map((e) => [e.sourceKey, e]),
  );
  const inserts: CompanyInsert[] = [];
  const newRoles: RoleInsert[] = [];
  const activityRows: { companyId: string; code: string; licensed: boolean }[] = [];
  const activityCompanies: string[] = [];
  const unchanged: string[] = [];
  const changes: ChangeInsert[] = [];
  const changed: { record: KeyedRecord; old: ExistingCompany }[] = [];

  for (const r of batch) {
    const old = existing.get(r.sourceKey);
    if (!old) {
      const id = newId();
      inserts.push({
        id,
        ...companyColumns(r),
        firstSeenSnapshot: c.snapshotId,
        lastSeenSnapshot: c.snapshotId,
      });
      newRoles.push(...rolesOf(r, id, c.snapshotId));
      activityRows.push(...r.activities.map((a) => ({ companyId: id, ...a })));
      c.counters.created += 1;
      if (!c.firstLoad) {
        changes.push({
          id: newId(),
          companyId: id,
          snapshotId: c.snapshotId,
          kind: "new",
          newValue: { name: r.name },
        });
        if (r.idno) c.counters.changedIdnos.add(r.idno);
      }
    } else if (old.rowHash === r.rowHash && old.status !== "removed") {
      unchanged.push(old.id);
    } else {
      changed.push({ record: r, old });
    }
  }

  await insertCompanies(c.tx, inserts);
  await touchCompanies(c.tx, unchanged, c.snapshotId);

  if (changed.length > 0) {
    const open = await openRolesOf(
      c.tx,
      changed.map((x) => x.old.id),
    );
    const openByCompany = new Map<string, typeof open>();
    for (const role of open)
      openByCompany.set(role.companyId, [...(openByCompany.get(role.companyId) ?? []), role]);
    const toClose: string[] = [];
    for (const { record: r, old } of changed) {
      await updateCompany(c.tx, old.id, {
        ...companyColumns(r),
        lastSeenSnapshot: c.snapshotId,
        updatedAt: c.now(),
      });
      c.counters.changed += 1;
      if (r.idno) c.counters.changedIdnos.add(r.idno);
      const current = openByCompany.get(old.id) ?? [];
      const wanted = new Map(r.roles.map((role) => [roleKey(role), role]));
      const have = new Set(current.map(roleKey));
      for (const role of current) if (!wanted.has(roleKey(role))) toClose.push(role.id);
      for (const [key, role] of wanted) {
        if (!have.has(key)) {
          newRoles.push({
            id: newId(),
            companyId: old.id,
            ...role,
            validFromSnapshot: c.snapshotId,
          });
        }
      }
      activityCompanies.push(old.id);
      activityRows.push(...r.activities.map((a) => ({ companyId: old.id, ...a })));
      const diff = (kind: ChangeInsert["kind"], before: unknown, after: unknown) => {
        if (before !== after) {
          changes.push({
            id: newId(),
            companyId: old.id,
            snapshotId: c.snapshotId,
            kind,
            oldValue: before,
            newValue: after,
          });
        }
      };
      diff("name", old.name, r.name);
      diff("address", old.address, r.address);
      diff("status", old.status, r.status);
      diff("leaders", old.leadersRaw, r.leadersRaw);
      diff("founders", old.foundersRaw, r.foundersRaw);
    }
    await closeRoles(c.tx, toClose, c.snapshotId);
  }

  await insertRoles(c.tx, newRoles);
  await replaceActivities(c.tx, activityCompanies, activityRows);
  await insertChanges(c.tx, changes);
}
