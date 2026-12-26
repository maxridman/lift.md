import { and, eq, gte, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import type { SearchFailure } from "../engine/part-search";
import type { AnswerDraft } from "../engine/supplier-answer";
import { answerReading } from "./schema";

/** Data access for pasted answers of suppliers (ADR-109). */

export type ReadingRow = typeof answerReading.$inferSelect;
type Claim = Pick<ReadingRow, "id" | "attempts">;

const isOpen = inArray(answerReading.status, ["waiting", "working"]);
const isFree = (now: Date) =>
  or(isNull(answerReading.leaseUntil), lte(answerReading.leaseUntil, now));

export async function countReadings(db: DbExecutor, by: string, since: Date): Promise<number> {
  return db.$count(
    answerReading,
    and(eq(answerReading.createdBy, by), gte(answerReading.createdAt, since)),
  );
}

/** Adds the reading; null while the same person has one running. */
export async function insertReading(
  tx: Tx,
  row: typeof answerReading.$inferInsert,
): Promise<ReadingRow | null> {
  const [added] = await tx
    .insert(answerReading)
    .values(row)
    .onConflictDoNothing({ target: answerReading.createdBy, where: isOpen })
    .returning();
  return added ?? null;
}

export async function selectReading(db: DbExecutor, id: string): Promise<ReadingRow | null> {
  const [row] = await db.select().from(answerReading).where(eq(answerReading.id, id));
  return row ?? null;
}

/** Takes the reading for one worker; null when it is done or another worker holds it. */
export async function claimReading(
  db: DbExecutor,
  id: string,
  now: Date,
  leaseUntil: Date,
): Promise<ReadingRow | null> {
  const [row] = await db
    .update(answerReading)
    .set({ status: "working", attempts: sql`${answerReading.attempts} + 1`, leaseUntil })
    .where(and(eq(answerReading.id, id), isOpen, isFree(now)))
    .returning();
  return row ?? null;
}

/** The claim this worker holds: nothing is written once another attempt took over. */
const held = (claim: Claim) =>
  and(
    eq(answerReading.id, claim.id),
    eq(answerReading.status, "working"),
    eq(answerReading.attempts, claim.attempts),
  );

export async function releaseReading(db: DbExecutor, claim: Claim): Promise<void> {
  await db.update(answerReading).set({ status: "waiting", leaseUntil: null }).where(held(claim));
}

/** Ends the reading and erases the text; false when another attempt took over. */
export async function finishReading(
  tx: Tx,
  claim: Claim,
  outcome: { status: "done"; draft: AnswerDraft } | { status: "failed"; failure: SearchFailure },
  now: Date,
): Promise<boolean> {
  const rows = await tx
    .update(answerReading)
    .set({
      status: outcome.status,
      failure: outcome.status === "failed" ? outcome.failure : null,
      draft: outcome.status === "done" ? outcome.draft : null,
      answer: null,
      leaseUntil: null,
      finishedAt: now,
    })
    .where(held(claim))
    .returning({ id: answerReading.id });
  return rows.length > 0;
}

/** Gives up readings nobody finished in time or is working on. */
export async function failStaleReadings(
  db: DbExecutor,
  options: { before: Date; now: Date; by?: string },
): Promise<number> {
  const rows = await db
    .update(answerReading)
    .set({
      status: "failed",
      failure: "unavailable",
      answer: null,
      leaseUntil: null,
      finishedAt: options.now,
    })
    .where(
      and(
        isOpen,
        lt(answerReading.createdAt, options.before),
        isFree(options.now),
        options.by ? eq(answerReading.createdBy, options.by) : undefined,
      ),
    )
    .returning({ id: answerReading.id });
  return rows.length;
}

export async function eraseOldDrafts(db: DbExecutor, before: Date): Promise<number> {
  const rows = await db
    .update(answerReading)
    .set({ draft: null })
    .where(and(isNotNull(answerReading.draft), lt(answerReading.finishedAt, before)))
    .returning({ id: answerReading.id });
  return rows.length;
}
