import { z } from "zod";

import { runPaidSearchCall } from "@/modules/assistant";
import { recordAudit } from "@/modules/audit";
import { actorOnBehalfOf } from "@/modules/identity";
import { liftCodesIn, mentionsClient } from "@/modules/register";
import { actingUser, type ActorContext, authorize, can, systemActor } from "@/platform/actor";
import { chisinauTimeOn, todayInChisinau } from "@/platform/dates";
import { type Db, type DbExecutor, inTransaction, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, ValidationFailed } from "@/platform/problem";

import {
  type CandidateRow,
  claimSearch,
  countSearches,
  deleteOldCandidates,
  failStaleSearches,
  finishSearch,
  insertSearch,
  keepFound,
  lockSearchesOf,
  releaseSearch,
  type SearchRow,
  selectCandidates,
  selectLatestByKey,
  selectLatestSearches,
  selectRecentSearch,
  selectSearch,
} from "../db/part-search";
import { selectLines, selectRequest } from "../db/requests";
import type { Condition, Currency } from "../engine/landed-cost";
import {
  type Candidate,
  KEEP_DAYS,
  LEASE_MS,
  type Match,
  MAX_ATTEMPTS,
  outgoingProblems,
  type PartQuery,
  readPrice,
  REUSE_DAYS,
  type SearchFailure,
  SEARCHES_PER_DAY,
  STALE_MS,
} from "../engine/part-search";
import { normalizeCode } from "../engine/safety";
import type { PartSearchModels } from "../ports";
import { partSearchIdSchema, requestIdSchema, startPartSearchSchema } from "../schemas";
import { Declined, findOffers, type Pay } from "./find-offers";

/**
 * Searching the web for a part (ADR-108). Starting one is a row and an event
 * in one transaction; the worker makes the paid calls. What is found is only
 * shown: nothing is ordered, no seller is written to, and an offer becomes a
 * quote when a person adds it.
 */
export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();
const DAY_MS = 86_400_000;
const ago = (now: Date, ms: number) => new Date(now.getTime() - ms);

const USE = "procurement.sourcing.use" as const;
const MANAGE = "procurement.manage" as const;
const QUOTE_READ = "procurement.quote.read" as const;

export const PART_SEARCH_REQUESTED = "procurement.part_search.requested.v1";
export const PART_SEARCH_SUBSCRIBER = "procurement.part-search";

/** Whoever searches buys, sees prices and may spend the search's budget. */
function authorizeSearch(ctx: ActorContext): string {
  authorize(ctx, USE);
  authorize(ctx, MANAGE);
  authorize(ctx, QUOTE_READ);
  return actingUser(ctx, USE);
}

export interface OfferView {
  position: number;
  match: Match;
  url: string;
  site: string;
  title: string;
  seller: string | null;
  country: string | null;
  /** As the page writes it; nobody confirmed it. */
  priceText: string | null;
  /** The same price for the quote form, when its amount and currency are clear. */
  price: { amount: string; currency: Currency } | null;
  minQuantity: string | null;
  condition: Condition;
  quote: string | null;
}

export interface PartSearchView extends PartQuery {
  id: string;
  requestId: string;
  lineId: string;
  state: "pending" | "done" | "failed";
  failure: SearchFailure | null;
  createdAt: string;
  offers: OfferView[];
}

function offerOf(row: CandidateRow): OfferView {
  const { searchId: _search, createdAt: _at, priceText, ...rest } = row;
  const price = priceText ? readPrice(priceText) : null;
  return {
    ...rest,
    priceText,
    price: price && {
      amount: `${price.minor / 100n}.${String(price.minor % 100n).padStart(2, "0")}`,
      currency: price.currency,
    },
  };
}

function viewOf(row: SearchRow, candidates: readonly CandidateRow[]): PartSearchView {
  return {
    id: row.id,
    requestId: row.requestId,
    lineId: row.requestLineId,
    partName: row.partName,
    partNumber: row.partNumber,
    make: row.make,
    model: row.model,
    note: row.note,
    state: row.status === "done" || row.status === "failed" ? row.status : "pending",
    failure: row.failure,
    createdAt: row.createdAt.toISOString(),
    offers: candidates.filter((c) => c.searchId === row.id).map(offerOf),
  };
}
const viewWithOffers = async (db: DbExecutor, row: SearchRow) =>
  viewOf(row, await selectCandidates(db, [row.id]));

/** Refuses a text that would tell someone outside about a client or a building. */
async function assertMayLeave(db: DbExecutor, requestId: string, query: PartQuery): Promise<void> {
  const problems = outgoingProblems(query, { liftCodes: liftCodesIn });
  if (problems.length > 0) throw new ValidationFailed(problems);
  // Our own check, not the person's look at the clients: a buyer needn't have the register.
  const guard = systemActor("worker:procurement.part-search-guard", ["register.read"], {
    requestId,
  });
  for (const path of ["partName", "partNumber", "make", "model", "note"] as const) {
    const text = query[path];
    if (text && (await mentionsClient(db, guard, { text }))) {
      throw new ValidationFailed([{ path, code: "part_search_private" }]);
    }
  }
}

/** Gives up the searches nobody will finish, with their audit row. */
async function sweepStale(tx: Tx, ctx: ActorContext, now: Date, key?: string): Promise<number> {
  const failed = await failStaleSearches(tx, { before: ago(now, STALE_MS), now, key });
  if (failed > 0) {
    await recordAudit(tx, ctx, {
      action: "procurement.part_search.give_up",
      entityType: "part_search",
      entityId: "sweep",
      before: null,
      after: { failed },
    });
  }
  return failed;
}

/** Starts a search for one item, or returns the running or recent one for the same number. */
export async function startPartSearch(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof startPartSearchSchema>,
  deps: Deps = {},
): Promise<PartSearchView> {
  const by = authorizeSearch(ctx);
  const { requestId, lineId, again, ...query } = startPartSearchSchema.parse(input);
  await assertMayLeave(db, ctx.requestId, query);
  const now = clock(deps);
  const number = normalizeCode(query.partNumber);
  const searchKey = number ?? `item:${lineId}`;
  return inTransaction(db, async (tx) => {
    const request = await selectRequest(tx, requestId);
    const line = (await selectLines(tx, requestId)).find((l) => l.id === lineId);
    if (!request || !line) throw new NotFound();
    if (request.status !== "new") throw new Conflict("quotes_closed");
    await lockSearchesOf(tx, by);
    await sweepStale(tx, ctx, now, searchKey);
    const recent =
      number && !again
        ? await selectRecentSearch(tx, searchKey, ago(now, REUSE_DAYS * DAY_MS))
        : null;
    // Found for another item or request: shown for the item it is asked for now.
    if (recent) return { ...(await viewWithOffers(tx, recent)), requestId, lineId };
    if (
      (await countSearches(tx, by, chisinauTimeOn(todayInChisinau(now), 0))) >= SEARCHES_PER_DAY
    ) {
      throw new Conflict("part_search_daily_limit");
    }
    const { row, added } = await insertSearch(tx, {
      ...query,
      id: newId(now),
      requestId,
      requestLineId: lineId,
      searchKey,
      createdBy: by,
      createdAt: now,
    });
    if (!added) return { ...viewOf(row, []), requestId, lineId };
    await recordAudit(tx, ctx, {
      action: "procurement.part_search.start",
      entityType: "part_search",
      entityId: row.id,
      before: null,
      after: { requestId, requestLineId: lineId, ...query },
    });
    await emit(tx, ctx, {
      type: PART_SEARCH_REQUESTED,
      aggregateType: "part_search",
      aggregateId: row.id,
      payload: { searchId: row.id },
    });
    return viewOf(row, []);
  });
}

/** One search; the window asks until it is finished. */
export async function getPartSearch(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof partSearchIdSchema>,
): Promise<PartSearchView> {
  authorizeSearch(ctx);
  const { id } = partSearchIdSchema.parse(input);
  const row = await selectSearch(db, id);
  if (!row) throw new NotFound();
  return viewWithOffers(db, row);
}

/** The last search of each item of a request, while its offers are kept. */
export async function listPartSearches(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof requestIdSchema>,
  deps: Deps = {},
): Promise<PartSearchView[]> {
  authorizeSearch(ctx);
  const { id } = requestIdSchema.parse(input);
  const since = ago(clock(deps), KEEP_DAYS * DAY_MS);
  const lines = await selectLines(db, id);
  const keys = new Map(lines.map((l) => [l.id, normalizeCode(l.code)]));
  const [own, shared] = await Promise.all([
    selectLatestSearches(db, id, since),
    selectLatestByKey(
      db,
      [...keys.values()].filter((k) => k !== null),
      since,
    ),
  ]);
  // The item's own search or a newer one of the same number, made for another item.
  const shown = lines.flatMap((line) => {
    const [last] = [...own, ...shared]
      .filter((s) => s.requestLineId === line.id || s.searchKey === keys.get(line.id))
      .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return last ? [{ ...last, requestId: id, requestLineId: line.id }] : [];
  });
  const candidates = await selectCandidates(db, [...new Set(shown.map((s) => s.id))]);
  return shown.map((s) => viewOf(s, candidates));
}

/* The worker */

const jobSchema = z.object({ searchId: z.uuid() });

/** Ends the search with a reason the person sees; no retry. */
class GiveUp extends Error {
  constructor(readonly failure: SearchFailure) {
    super(failure);
  }
}
/** Another attempt's lease has not run out yet. */
class StillHeld extends Error {}
const isPermanent = (error: unknown) =>
  error instanceof Declined ||
  (error instanceof Error && "permanent" in error && error.permanent === true);

export interface SearchDeps extends Deps {
  /** Undefined without ANTHROPIC_API_KEY. */
  models?: PartSearchModels;
}

async function work(
  db: Db,
  worker: ActorContext,
  search: SearchRow,
  deps: SearchDeps,
): Promise<Candidate[]> {
  if (search.attempts > MAX_ATTEMPTS) throw new GiveUp("unavailable");
  if (!deps.models) throw new GiveUp("not_configured");
  const person = await actorOnBehalfOf(db, {
    userId: search.createdBy,
    job: PART_SEARCH_SUBSCRIBER,
    requestId: search.id,
    now: clock(deps),
  });
  if (!person || ![USE, MANAGE, QUOTE_READ].every((p) => can(person, p))) {
    throw new GiveUp("no_access");
  }
  const pay: Pay = async (spend, run) => {
    const paid = await runPaidSearchCall(
      db,
      worker,
      { ...spend, userId: search.createdBy },
      run,
      deps,
    );
    if (paid.status === "done") return paid.reply;
    throw new GiveUp(paid.status === "budget" ? "budget" : "not_configured");
  };
  return findOffers(search, {
    models: deps.models,
    pay,
    found: search.found,
    keep: (sources) => keepFound(db, search, sources),
  });
}

/** Makes one search. Throws when another try is worth it; the job queue makes it. */
export async function runPartSearch(
  db: Db,
  ctx: ActorContext,
  job: { payload: unknown },
  deps: SearchDeps = {},
): Promise<"done" | "skipped" | SearchFailure> {
  authorize(ctx, USE);
  const { searchId } = jobSchema.parse(job.payload);
  const started = clock(deps);
  const search = await claimSearch(db, searchId, started, new Date(started.getTime() + LEASE_MS));
  if (!search) {
    const row = await selectSearch(db, searchId);
    // Held by a worker that may have been stopped halfway: this job comes back after its lease.
    if (row?.leaseUntil && row.leaseUntil > started) throw new StillHeld("part search still held");
    return "skipped";
  }
  let outcome: Parameters<typeof finishSearch>[2];
  try {
    outcome = { status: "done", candidates: await work(db, ctx, search, deps) };
  } catch (error) {
    if (error instanceof GiveUp) outcome = { status: "failed", failure: error.failure };
    else if (isPermanent(error) || search.attempts >= MAX_ATTEMPTS) {
      outcome = { status: "failed", failure: "unavailable" };
    } else {
      await releaseSearch(db, search);
      throw error;
    }
  }
  const saved = await save(db, ctx, search, outcome, clock(deps)).catch(async (error: unknown) => {
    // Free for the job's next try: with the lease held it would be passed over.
    await releaseSearch(db, search);
    throw error;
  });
  if (!saved) return "skipped";
  return outcome.status === "failed" ? outcome.failure : "done";
}

function save(
  db: Db,
  ctx: ActorContext,
  search: SearchRow,
  outcome: Parameters<typeof finishSearch>[2],
  now: Date,
): Promise<boolean> {
  return inTransaction(db, async (tx) => {
    if (!(await finishSearch(tx, search, outcome, now))) return false;
    await recordAudit(tx, ctx, {
      action: "procurement.part_search.finish",
      entityType: "part_search",
      entityId: search.id,
      before: null,
      after:
        outcome.status === "failed"
          ? { failure: outcome.failure }
          : {
              found: outcome.candidates.length,
              exact: outcome.candidates.filter((c) => c.match === "exact").length,
            },
    });
    return true;
  });
}

/** The worker's sweep: gives up searches left hanging and deletes offers found over 30 days ago. */
export async function sweepPartSearches(
  db: Db,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<{ failed: number; deleted: number }> {
  authorize(ctx, USE);
  const now = clock(deps);
  return inTransaction(db, async (tx) => {
    const done = {
      failed: await sweepStale(tx, ctx, now),
      deleted: await deleteOldCandidates(tx, ago(now, KEEP_DAYS * DAY_MS)),
    };
    if (done.deleted) {
      await recordAudit(tx, ctx, {
        action: "procurement.part_search.sweep",
        entityType: "part_search",
        entityId: "sweep",
        before: null,
        after: { deleted: done.deleted },
      });
    }
    return done;
  });
}
