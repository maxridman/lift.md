/**
 * The daily read of the tender source (ADR-095, Max 2026-12-19: once a day).
 * Walks the change feed from the saved cursor, reads each changed process,
 * keeps those the rules match and refreshes the ones already kept (deadline,
 * cancellation, awards). The cursor is saved after each page, so a run that
 * stops resumes where it was. One run at a time per source.
 */
import { recordAudit } from "@/modules/audit";
import { listPermissionHolders } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { type ActorContext, authorize, can } from "@/platform/actor";
import { type Db, type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";

import {
  insertTender,
  selectParticipation,
  selectParticipationLots,
  selectRules,
  selectSetting,
  selectSyncState,
  selectTenderByOcid,
  setSuggestedOutcome,
  type SourceFields,
  updateSyncState,
  updateTenderSource,
} from "../db/tenders";
import { type CompiledRules, compileRules, matchProcess } from "../engine/match";
import { suggestOutcome } from "../engine/outcome";
import { isOpenForBids, readProcess, type TenderProcess } from "../engine/process";
import type { TenderFeed } from "../ports";

const SETTINGS = "tenders.settings" as const;
const DAY_MS = 86_400_000;
/** A run older than this is taken as dead (the worker was stopped). */
const STALE_RUN_MS = 2 * 3_600_000;
/**
 * A run reads until it catches up, at most this many pages (100 changes each)
 * and for at most RUN_BUDGET_MS, so it ends well inside the job's one-hour
 * expiry and the stale-run window; the next run goes on from the cursor. The
 * first run over a 90-day look-back is about 50,000 changes (MTender, 2026-12).
 */
const MAX_PAGES = 1000;
const RUN_BUDGET_MS = 40 * 60_000;
const PARALLEL = 4;
const MAX_ERROR = 500;
/** A tender without lots on the source has one lot under this id. */
export const WHOLE_TENDER_LOT = "-";

export type SyncCounts = {
  read: number;
  matched: number;
  created: number;
  updated: number;
  failed: number;
};

export type SyncResult =
  | { outcome: "skipped"; reason: "running" }
  /** `since`: the previous good run's end (epoch before the first): tenders after it are new to people. */
  | { outcome: "done"; counts: SyncCounts; cursor: string; since: Date }
  | { outcome: "failed"; counts: SyncCounts; error: string };

export interface SyncDeps {
  feed: TenderFeed;
  /** The company's IDNO from Company Details, to tell won from lost. */
  ourIdno: string | null;
  now?: () => Date;
}

/** The fields a kept tender takes from the source; amounts in jsonb as strings of bani. */
export function sourceFields(
  process: TenderProcess,
  rules: CompiledRules,
  now: Date,
): SourceFields {
  const match = matchProcess(process, rules);
  const bani = (v: bigint | null) => (v === null ? null : v.toString());
  // Source text is untrusted: every stored string and list is capped.
  const cut = (v: string | null, max = TEXT_MAX) => (v === null ? null : v.slice(0, max));
  return {
    ocid: process.ocid,
    stageIds: process.stageIds,
    title: process.title.slice(0, 2000),
    description: cut(process.description, DESCRIPTION_MAX),
    buyerName: cut(process.buyer?.name ?? null),
    buyerIdno: cut(process.buyer?.idno ?? null, 40),
    region: cut(process.region),
    valueBani: process.valueBani,
    currency: process.currency,
    mainCpv: process.mainCpv,
    cpv: process.cpv,
    matchedCpv: match.cpv,
    matchedKeywords: match.keywords,
    procurementMethod: process.procurementMethod,
    tenderStatus: process.tenderStatus,
    statusDetails: process.statusDetails,
    bidDeadline: process.bidDeadline,
    enquiryDeadline: process.enquiryDeadline,
    openUntil: isOpenForBids(process, now) ? process.bidDeadline : null,
    publishedAt: process.publishedAt,
    sourceChangedAt: process.changedAt,
    lots: process.lots
      .slice(0, LIST_MAX)
      .map((l) => ({ ...l, title: l.title.slice(0, TEXT_MAX), valueBani: bani(l.valueBani) })),
    items: process.items
      .slice(0, LIST_MAX)
      .map((i) => ({ ...i, description: i.description.slice(0, TEXT_MAX) })),
    documents: process.documents
      .slice(0, LIST_MAX)
      .map((d) => ({ ...d, title: d.title.slice(0, TEXT_MAX) })),
    awards: process.awards.slice(0, LIST_MAX).map((a) => ({
      ...a,
      supplierName: cut(a.supplierName),
      valueBani: bani(a.valueBani),
    })),
  };
}

type Kept = { kept: "created" | "updated" | "skipped"; matched: boolean };

const BID = "tenders.bid" as const;
const ACTIVE = new Set(["preparing", "submitted"]);
const TITLE_MAX = 200;
const TEXT_MAX = 1000;
const DESCRIPTION_MAX = 10_000;
const LIST_MAX = 300;

export const shortTitle = (title: string): string =>
  title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title;

/** A bell to the participation's lead, or to everyone with tenders.bid when it has none. */
export async function tellParticipants(
  db: DbExecutor,
  ctx: ActorContext,
  leadUserId: string | null,
  notice:
    | { template: "tenders.tender.changed"; data: { tenderId: string; title: string } }
    | {
        template: "tenders.deadline.soon";
        data: { tenderId: string; title: string; days: number };
      },
): Promise<void> {
  if (!can(ctx, BID)) return;
  const userIds = leadUserId
    ? [leadUserId]
    : await listPermissionHolders(db, ctx, { permission: BID });
  await notifyUsers(db, ctx, { ...notice, userIds });
}

async function keepProcess(
  db: Db,
  ctx: ActorContext,
  deps: SyncDeps,
  process: TenderProcess,
  rules: CompiledRules,
  now: Date,
): Promise<Kept> {
  const matched = matchProcess(process, rules).matched;
  return inTransaction(db, async (tx) => {
    const existing = await selectTenderByOcid(tx, deps.feed.source, process.ocid, { lock: true });
    if (!existing && !matched) return { kept: "skipped", matched };
    const fields = sourceFields(process, rules, now);
    if (!existing) {
      await insertTender(tx, {
        id: newId(now),
        source: deps.feed.source,
        ...fields,
        createdAt: now,
        updatedAt: now,
      });
      return { kept: "created", matched };
    }
    await updateTenderSource(tx, existing.id, fields, now);
    const participation = await selectParticipation(tx, existing.id, { lock: true });
    if (!participation) return { kept: "updated", matched };
    const deadlineMoved = existing.bidDeadline?.getTime() !== fields.bidDeadline?.getTime();
    const statusChanged = existing.tenderStatus !== fields.tenderStatus;
    if ((deadlineMoved || statusChanged) && ACTIVE.has(participation.status)) {
      await tellParticipants(tx, ctx, participation.leadUserId, {
        template: "tenders.tender.changed",
        data: { tenderId: existing.id, title: shortTitle(process.title) },
      });
    }
    const lotIds = (await selectParticipationLots(tx, existing.id))
      .filter((l) => l.priceBani !== null && l.lotId !== WHOLE_TENDER_LOT)
      .map((l) => l.lotId);
    const outcome = suggestOutcome({ awards: process.awards, ourIdno: deps.ourIdno, lotIds });
    const suggested = outcome === "unknown" ? null : outcome;
    if (suggested !== participation.suggestedOutcome) {
      await setSuggestedOutcome(tx, existing.id, suggested);
      await recordAudit(tx, ctx, {
        action: "tenders.participation.outcome_suggested",
        entityType: "tender",
        entityId: existing.id,
        before: { suggestedOutcome: participation.suggestedOutcome },
        after: { suggestedOutcome: suggested },
      });
    }
    return { kept: "updated", matched };
  });
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** A source error the adapter marks final (404, refused id) is not worth retrying. */
const isFinal = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { retryable?: unknown }).retryable === false;

type ReadOutcome = Kept | { error: string; retry: boolean };

/**
 * Reads and keeps one process. A malformed record or a final source error
 * is skipped; anything else (network, 5xx, database) is retried next run.
 */
async function readOne(
  db: Db,
  ctx: ActorContext,
  deps: SyncDeps,
  ocid: string,
  rules: CompiledRules,
  clock: () => Date,
): Promise<ReadOutcome> {
  let json: unknown;
  try {
    json = await deps.feed.getProcess(ocid);
  } catch (error) {
    return { error: errorText(error), retry: !isFinal(error) };
  }
  let process: TenderProcess;
  try {
    process = readProcess(json);
  } catch (error) {
    return { error: errorText(error), retry: false };
  }
  try {
    return await keepProcess(db, ctx, deps, process, rules, clock());
  } catch (error) {
    return { error: errorText(error), retry: true };
  }
}

async function inBatches<T>(
  items: readonly T[],
  size: number,
  work: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < items.length; i += size) {
    await Promise.all(items.slice(i, i + size).map(work));
  }
}

/** Claims the source's run; false when another run is going. */
async function claim(db: Db, source: string, by: string | null, now: Date): Promise<boolean> {
  // `startedAt` is the run's token: a run that outlived STALE_RUN_MS and lost
  // its claim can no longer move the cursor or finish (see `owned`).
  return inTransaction(db, async (tx) => {
    const state = await selectSyncState(tx, source, { lock: true });
    const running =
      state.startedAt !== null &&
      (state.finishedAt === null || state.finishedAt < state.startedAt) &&
      now.getTime() - state.startedAt.getTime() < STALE_RUN_MS;
    if (running) return false;
    await updateSyncState(tx, source, { startedAt: now, requestedBy: by });
    return true;
  });
}

async function finish(
  db: Db,
  ctx: ActorContext,
  run: { source: string; startedAt: Date },
  at: Date,
  counts: SyncCounts,
  result: { ok: boolean; error: string | null },
): Promise<void> {
  const { source } = run;
  await inTransaction(db, async (tx) => {
    const owned = await updateSyncState(
      tx,
      source,
      {
        finishedAt: at,
        lastError: result.error,
        lastCounts: counts,
        ...(result.ok ? { lastOkAt: at } : {}),
      },
      run.startedAt,
    );
    if (!owned) return;
    await recordAudit(tx, ctx, {
      action: result.ok ? "tenders.sync.done" : "tenders.sync.failed",
      entityType: "tender_sync",
      entityId: source,
      after: { ...counts, ...(result.error ? { error: result.error } : {}) },
    });
  });
}

async function activeRules(db: Db): Promise<CompiledRules> {
  const active = (await selectRules(db)).filter((r) => r.active);
  return compileRules({
    cpv: active.filter((r) => r.kind === "cpv").map((r) => r.value),
    keywords: active.filter((r) => r.kind === "keyword").map((r) => r.value),
  });
}

export async function runTenderSync(
  db: Db,
  ctx: ActorContext,
  deps: SyncDeps,
): Promise<SyncResult> {
  authorize(ctx, SETTINGS);
  const clock = deps.now ?? (() => new Date());
  const source = deps.feed.source;
  const startedAt = clock();
  if (!(await claim(db, source, ctx.kind === "user" ? ctx.userId : null, startedAt))) {
    return { outcome: "skipped", reason: "running" };
  }

  const run = { source, startedAt };
  const counts: SyncCounts = { read: 0, matched: 0, created: 0, updated: 0, failed: 0 };
  const skipped: string[] = [];
  let cursor = "";
  let since = new Date(0);
  try {
    const [state, setting, rules] = await Promise.all([
      selectSyncState(db, source),
      selectSetting(db),
      activeRules(db),
    ]);
    since = state.lastOkAt ?? since;
    cursor =
      state.cursor ?? new Date(startedAt.getTime() - setting.lookbackDays * DAY_MS).toISOString();
    for (let page = 0; page < MAX_PAGES; page += 1) {
      if (page > 0 && clock().getTime() - startedAt.getTime() > RUN_BUDGET_MS) break;
      const changed = await deps.feed.listChanged(cursor);
      if (changed.ids.length === 0 || changed.next === cursor) break;
      const held: string[] = [];
      await inBatches(changed.ids, PARALLEL, async ({ ocid }) => {
        counts.read += 1;
        const outcome = await readOne(db, ctx, deps, ocid, rules, clock);
        if ("kept" in outcome) {
          if (outcome.matched) counts.matched += 1;
          if (outcome.kept === "created") counts.created += 1;
          if (outcome.kept === "updated") counts.updated += 1;
          return;
        }
        counts.failed += 1;
        (outcome.retry ? held : skipped).push(`${ocid}: ${outcome.error}`.slice(0, 200));
      });
      if (held.length > 0) {
        // The cursor stays before this page, so the next run reads it again.
        throw new Error(
          `${held.length} not read, tried again next run: ${held.slice(0, 3).join("; ")}`,
        );
      }
      cursor = changed.next;
      if (!(await updateSyncState(db, source, { cursor }, startedAt))) {
        throw new Error("the run lost its claim to a newer run");
      }
    }
  } catch (error) {
    const message = errorText(error).slice(0, MAX_ERROR);
    await finish(db, ctx, run, clock(), counts, { ok: false, error: message });
    return { outcome: "failed", counts, error: message };
  }
  // A record that can never be read (malformed, gone) is skipped and noted, not retried.
  const note =
    skipped.length > 0 ? `${skipped.length} skipped: ${skipped.slice(0, 3).join("; ")}` : null;
  await finish(db, ctx, run, clock(), counts, {
    ok: true,
    error: note?.slice(0, MAX_ERROR) ?? null,
  });
  return { outcome: "done", counts, cursor, since };
}
