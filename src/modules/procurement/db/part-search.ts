import { and, asc, count, desc, eq, gte, inArray, isNull, lt, lte, ne, or, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";
import { Conflict } from "@/platform/problem";

import type { Candidate, SearchFailure, SearchSource } from "../engine/part-search";
import { sourcingCandidate, sourcingSearch } from "./schema";

/** Data access for web searches of parts and what they found (ADR-108). */

export type SearchRow = typeof sourcingSearch.$inferSelect;
export type CandidateRow = typeof sourcingCandidate.$inferSelect;
type Claim = Pick<SearchRow, "id" | "attempts">;

const OPEN = ["waiting", "working"] as const;
const isOpen = inArray(sourcingSearch.status, OPEN);

export async function countSearches(db: DbExecutor, by: string, since: Date): Promise<number> {
  return db.$count(
    sourcingSearch,
    and(eq(sourcingSearch.createdBy, by), gte(sourcingSearch.createdAt, since)),
  );
}

/** One person's starts one after another, so two at once can't both pass the day's limit. */
export async function lockSearchesOf(tx: Tx, by: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('procurement.part_search'), hashtext(${by}))`,
  );
}

/** The last search with this key that found its answer since then. */
export async function selectRecentSearch(
  db: DbExecutor,
  key: string,
  since: Date,
): Promise<SearchRow | null> {
  const [row] = await db
    .select()
    .from(sourcingSearch)
    .where(
      and(
        eq(sourcingSearch.searchKey, key),
        eq(sourcingSearch.status, "done"),
        gte(sourcingSearch.createdAt, since),
      ),
    )
    .orderBy(desc(sourcingSearch.createdAt), desc(sourcingSearch.id))
    .limit(1);
  return row ?? null;
}

/** Adds the search, or returns the one with the same key that is still running. */
export async function insertSearch(
  tx: Tx,
  row: typeof sourcingSearch.$inferInsert,
): Promise<{ row: SearchRow; added: boolean }> {
  const [added] = await tx
    .insert(sourcingSearch)
    .values(row)
    .onConflictDoNothing({ target: sourcingSearch.searchKey, where: isOpen })
    .returning();
  if (added) return { row: added, added: true };
  const [running] = await tx
    .select()
    .from(sourcingSearch)
    .where(and(eq(sourcingSearch.searchKey, row.searchKey), isOpen));
  // It ended between the two statements: the person presses again.
  if (!running) throw new Conflict("stale");
  return { row: running, added: false };
}

export async function selectSearch(db: DbExecutor, id: string): Promise<SearchRow | null> {
  const [row] = await db.select().from(sourcingSearch).where(eq(sourcingSearch.id, id));
  return row ?? null;
}

/** The last search of each item of a request since then. */
export async function selectLatestSearches(
  db: DbExecutor,
  requestId: string,
  since: Date,
): Promise<SearchRow[]> {
  return db
    .selectDistinctOn([sourcingSearch.requestLineId])
    .from(sourcingSearch)
    .where(and(eq(sourcingSearch.requestId, requestId), gte(sourcingSearch.createdAt, since)))
    .orderBy(sourcingSearch.requestLineId, desc(sourcingSearch.createdAt), desc(sourcingSearch.id));
}

/** The last search of each number since then, whichever item it was made for; failed ones left out. */
export async function selectLatestByKey(
  db: DbExecutor,
  keys: readonly string[],
  since: Date,
): Promise<SearchRow[]> {
  if (keys.length === 0) return [];
  return db
    .selectDistinctOn([sourcingSearch.searchKey])
    .from(sourcingSearch)
    .where(
      and(
        inArray(sourcingSearch.searchKey, [...keys]),
        ne(sourcingSearch.status, "failed"),
        gte(sourcingSearch.createdAt, since),
      ),
    )
    .orderBy(sourcingSearch.searchKey, desc(sourcingSearch.createdAt), desc(sourcingSearch.id));
}

export async function selectCandidates(
  db: DbExecutor,
  searchIds: readonly string[],
): Promise<CandidateRow[]> {
  if (searchIds.length === 0) return [];
  return db
    .select()
    .from(sourcingCandidate)
    .where(inArray(sourcingCandidate.searchId, [...searchIds]))
    .orderBy(asc(sourcingCandidate.searchId), asc(sourcingCandidate.position));
}

/** Takes the search for one worker; null when it is done or another worker holds it. */
export async function claimSearch(
  db: DbExecutor,
  id: string,
  now: Date,
  leaseUntil: Date,
): Promise<SearchRow | null> {
  const [row] = await db
    .update(sourcingSearch)
    .set({ status: "working", attempts: sql`${sourcingSearch.attempts} + 1`, leaseUntil })
    .where(
      and(
        eq(sourcingSearch.id, id),
        isOpen,
        or(isNull(sourcingSearch.leaseUntil), lte(sourcingSearch.leaseUntil, now)),
      ),
    )
    .returning();
  return row ?? null;
}

/** The claim this worker holds: nothing is written once another attempt took over. */
const held = (claim: Claim) =>
  and(
    eq(sourcingSearch.id, claim.id),
    eq(sourcingSearch.status, "working"),
    eq(sourcingSearch.attempts, claim.attempts),
  );

export async function keepFound(
  db: DbExecutor,
  claim: Claim,
  found: SearchSource[],
): Promise<void> {
  await db.update(sourcingSearch).set({ found }).where(held(claim));
}

export async function releaseSearch(db: DbExecutor, claim: Claim): Promise<void> {
  await db.update(sourcingSearch).set({ status: "waiting", leaseUntil: null }).where(held(claim));
}

/** Ends the search and writes what it found; false when another attempt took over. */
export async function finishSearch(
  tx: Tx,
  claim: Claim,
  outcome:
    { status: "done"; candidates: Candidate[] } | { status: "failed"; failure: SearchFailure },
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(sourcingSearch)
    .set({
      status: outcome.status,
      failure: outcome.status === "failed" ? outcome.failure : null,
      found: null,
      leaseUntil: null,
      finishedAt: now,
    })
    .where(held(claim))
    .returning({ id: sourcingSearch.id });
  if (rows.length === 0) return false;
  if (outcome.status === "done" && outcome.candidates.length > 0) {
    await tx.insert(sourcingCandidate).values(
      outcome.candidates.map((c, position) => ({
        ...c,
        searchId: claim.id,
        position,
        createdAt: now,
      })),
    );
  }
  return true;
}

/** Gives up searches nobody finished in time or is working on, so the part can be searched again. */
export async function failStaleSearches(
  db: DbExecutor,
  options: { before: Date; now: Date; key?: string },
): Promise<number> {
  const rows = await db
    .update(sourcingSearch)
    .set({
      status: "failed",
      failure: "unavailable",
      found: null,
      leaseUntil: null,
      finishedAt: options.now,
    })
    .where(
      and(
        isOpen,
        lt(sourcingSearch.createdAt, options.before),
        or(isNull(sourcingSearch.leaseUntil), lte(sourcingSearch.leaseUntil, options.now)),
        options.key ? eq(sourcingSearch.searchKey, options.key) : undefined,
      ),
    )
    .returning({ id: sourcingSearch.id });
  return rows.length;
}

export async function deleteOldCandidates(db: DbExecutor, before: Date): Promise<number> {
  const old = lt(sourcingCandidate.createdAt, before);
  const [found] = await db.select({ n: count() }).from(sourcingCandidate).where(old);
  if (!found?.n) return 0;
  await db.delete(sourcingCandidate).where(old);
  return found.n;
}
