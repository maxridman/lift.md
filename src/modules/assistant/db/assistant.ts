import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  notExists,
  or,
  sql,
} from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { type BudgetLine, type Failure, LINE_PURPOSES, LINES } from "../engine/limits";
import { audio, budgetNotice, paidCall, question, settings } from "./schema";

/** Data access for the assistant (ADR-105). Only this module touches the assistant schema. */
export type QuestionRow = typeof question.$inferSelect;
export type PaidCallRow = typeof paidCall.$inferSelect;
export type SettingsRow = typeof settings.$inferSelect;

const OPEN = ["waiting", "working"] as const;

export async function insertQuestion(
  db: DbExecutor,
  row: typeof question.$inferInsert,
): Promise<void> {
  await db.insert(question).values(row);
}

/** A person's own question; anyone else's reads as missing. */
export async function selectOwnQuestion(
  db: DbExecutor,
  id: string,
  authorId: string,
): Promise<QuestionRow | null> {
  const [row] = await db
    .select()
    .from(question)
    .where(and(eq(question.id, id), eq(question.authorId, authorId)));
  return row ?? null;
}

export async function countAsked(db: DbExecutor, authorId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(question)
    .where(and(eq(question.authorId, authorId), gte(question.createdAt, since)));
  return row?.n ?? 0;
}

/** The person's last conversation, oldest question first. */
export async function selectLastConversation(
  db: DbExecutor,
  authorId: string,
  options: { since: Date; limit: number },
): Promise<QuestionRow[]> {
  const [last] = await db
    .select({ id: question.conversationId })
    .from(question)
    .where(and(eq(question.authorId, authorId), gte(question.createdAt, options.since)))
    .orderBy(desc(question.createdAt), desc(question.id))
    .limit(1);
  if (!last) return [];
  const rows = await db
    .select()
    .from(question)
    .where(and(eq(question.authorId, authorId), eq(question.conversationId, last.id)))
    .orderBy(desc(question.createdAt), desc(question.id))
    .limit(options.limit);
  return rows.reverse();
}

/** Answered questions asked before this one in its conversation, oldest first. */
export async function selectEarlierTurns(
  db: DbExecutor,
  current: Pick<QuestionRow, "id" | "authorId" | "conversationId" | "createdAt">,
  limit: number,
): Promise<{ question: string; answer: string | null }[]> {
  const rows = await db
    .select({ question: question.body, answer: question.answer })
    .from(question)
    .where(
      and(
        eq(question.authorId, current.authorId),
        eq(question.conversationId, current.conversationId),
        eq(question.status, "answered"),
        lt(question.createdAt, current.createdAt),
      ),
    )
    .orderBy(desc(question.createdAt), desc(question.id))
    .limit(limit);
  return rows.reverse().flatMap((r) => (r.question ? [{ ...r, question: r.question }] : []));
}

/** Takes the question for one worker; null when it is done or another worker holds it. */
export async function claimQuestion(
  db: DbExecutor,
  id: string,
  now: Date,
  leaseUntil: Date,
): Promise<QuestionRow | null> {
  const [row] = await db
    .update(question)
    .set({ status: "working", attempts: sql`${question.attempts} + 1`, leaseUntil })
    .where(
      and(
        eq(question.id, id),
        inArray(question.status, OPEN),
        or(isNull(question.leaseUntil), lte(question.leaseUntil, now)),
      ),
    )
    .returning();
  return row ?? null;
}

/** The claim this worker holds: nothing is written once another attempt took over. */
const held = (claim: Pick<QuestionRow, "id" | "attempts">) =>
  and(
    eq(question.id, claim.id),
    eq(question.status, "working"),
    eq(question.attempts, claim.attempts),
  );

export async function releaseQuestion(
  db: DbExecutor,
  claim: Pick<QuestionRow, "id" | "attempts">,
): Promise<void> {
  await db.update(question).set({ status: "waiting", leaseUntil: null }).where(held(claim));
}

export async function finishQuestion(
  db: DbExecutor,
  claim: Pick<QuestionRow, "id" | "attempts">,
  outcome:
    | {
        status: "answered";
        answered: boolean;
        answer: string | null;
        guideId: string | null;
        articleIds: string[];
        companyRule: boolean;
      }
    | { status: "failed"; failure: Failure },
  now: Date,
): Promise<boolean> {
  const rows = await db
    .update(question)
    .set({ ...outcome, leaseUntil: null, finishedAt: now })
    .where(held(claim))
    .returning({ id: question.id });
  return rows.length === 1;
}

/** Gives up questions nobody answered in time, so their authors can ask again. */
export async function failStale(
  db: DbExecutor,
  options: { before: Date; now: Date; authorId?: string },
): Promise<number> {
  const rows = await db
    .update(question)
    .set({
      status: "failed",
      failure: "unavailable",
      leaseUntil: null,
      finishedAt: options.now,
    })
    .where(
      and(
        inArray(question.status, OPEN),
        lt(question.createdAt, options.before),
        options.authorId ? eq(question.authorId, options.authorId) : undefined,
      ),
    )
    .returning({ id: question.id });
  return rows.length;
}

export async function deleteOldQuestions(db: DbExecutor, before: Date): Promise<number> {
  const rows = await db
    .delete(question)
    .where(lt(question.createdAt, before))
    .returning({ id: question.id });
  return rows.length;
}

/** A spoken question's words, once; its recording is erased in the same transaction. */
export async function saveTranscript(
  db: DbExecutor,
  claim: Pick<QuestionRow, "id" | "attempts">,
  body: string,
): Promise<void> {
  const rows = await db
    .update(question)
    .set({ body })
    .where(held(claim))
    .returning({ id: question.id });
  // Another worker took over: it still needs the recording.
  if (rows.length) await deleteAudio(db, claim.id, "question");
}

/* Recordings and spoken answers */

export type AudioRow = typeof audio.$inferSelect;
type AudioKind = AudioRow["kind"];

export async function insertAudio(db: DbExecutor, row: typeof audio.$inferInsert): Promise<void> {
  await db.insert(audio).values(row);
}

export async function selectAudio(
  db: DbExecutor,
  questionId: string,
  kind: AudioKind,
): Promise<AudioRow | null> {
  const [row] = await db
    .select()
    .from(audio)
    .where(and(eq(audio.questionId, questionId), eq(audio.kind, kind)));
  return row ?? null;
}

export async function deleteAudio(
  db: DbExecutor,
  questionId: string,
  kind: AudioKind,
): Promise<void> {
  await db.delete(audio).where(and(eq(audio.questionId, questionId), eq(audio.kind, kind)));
}

/** Moves the spoken answer on, only from one of the given states; false when it was elsewhere. */
export async function moveSpeech(
  db: DbExecutor,
  id: string,
  from: readonly QuestionRow["speech"][],
  to: QuestionRow["speech"],
): Promise<QuestionRow | null> {
  const [row] = await db
    .update(question)
    .set({ speech: to, speechAt: sql`now()` })
    .where(and(eq(question.id, id), inArray(question.speech, from)))
    .returning();
  return row ?? null;
}

/** Spoken answers whose worker is gone: the person may press again. */
export async function failStaleSpeech(db: DbExecutor, before: Date): Promise<void> {
  await db
    .update(question)
    .set({ speech: "failed" })
    .where(and(inArray(question.speech, ["waiting", "working"]), lt(question.speechAt, before)));
}

/** Answers marked as read whose audio is gone, as after a restore: the dump leaves it out. */
export async function resetLostSpeech(db: DbExecutor): Promise<void> {
  const kept = db
    .select({ one: sql`1` })
    .from(audio)
    .where(and(eq(audio.questionId, question.id), eq(audio.kind, "answer")));
  await db
    .update(question)
    .set({ speech: "none" })
    .where(and(eq(question.speech, "ready"), notExists(kept)));
}

/** Erases recordings past their time; an erased spoken answer can be made again. */
export async function deleteOldAudio(
  db: DbExecutor,
  before: { question: Date; answer: Date },
): Promise<number> {
  const rows = await db
    .delete(audio)
    .where(
      or(
        and(eq(audio.kind, "question"), lt(audio.createdAt, before.question)),
        and(eq(audio.kind, "answer"), lt(audio.createdAt, before.answer)),
      ),
    )
    .returning({ id: audio.questionId, kind: audio.kind });
  const spoken = rows.filter((r) => r.kind === "answer").map((r) => r.id);
  if (spoken.length) {
    await db.update(question).set({ speech: "none" }).where(inArray(question.id, spoken));
  }
  return rows.length;
}

/* Budget and paid calls */

/** The line's row in `settings`. */
const rowOf = (line: BudgetLine) => LINES.indexOf(line) + 1;
const inLine = (line: BudgetLine) => inArray(paidCall.purpose, [...LINE_PURPOSES[line]]);

export async function selectSettings(
  db: DbExecutor,
  line: BudgetLine,
  opts: { lock?: boolean } = {},
): Promise<SettingsRow> {
  const q = db
    .select()
    .from(settings)
    .where(eq(settings.id, rowOf(line)));
  const [row] = await (opts.lock ? q.for("update") : q);
  if (!row) throw new Error(`assistant.settings has no row for ${line} (migrations 0112, 0116)`);
  return row;
}

export async function updateBudget(
  db: DbExecutor,
  line: BudgetLine,
  set: { monthlyBudgetCents: number; updatedBy: string; updatedAt: Date },
): Promise<void> {
  await db
    .update(settings)
    .set({ ...set, version: sql`${settings.version} + 1` })
    .where(eq(settings.id, rowOf(line)));
}

/** Micro-dollars spent since then; a call without a known cost counts as its reservation. */
export async function sumSpent(db: DbExecutor, line: BudgetLine, since: Date): Promise<number> {
  const [row] = await db
    .select({
      total: sql<string>`COALESCE(SUM(COALESCE(${paidCall.costMicroUsd}, ${paidCall.reservedMicroUsd})), 0)`,
    })
    .from(paidCall)
    .where(and(inLine(line), gte(paidCall.createdAt, since)));
  return Number(row?.total ?? 0);
}

/** Paid readings of this answer so far; a refused one cost nothing and isn't counted. */
export async function countReadings(db: DbExecutor, questionId: string): Promise<number> {
  return db.$count(
    paidCall,
    and(
      eq(paidCall.questionId, questionId),
      eq(paidCall.purpose, "speak"),
      or(isNull(paidCall.costMicroUsd), gt(paidCall.costMicroUsd, 0)),
    ),
  );
}

export async function insertPaidCall(
  db: DbExecutor,
  row: typeof paidCall.$inferInsert,
): Promise<void> {
  await db.insert(paidCall).values(row);
}

export async function settlePaidCall(
  db: DbExecutor,
  id: string,
  set: Pick<
    typeof paidCall.$inferInsert,
    "costMicroUsd" | "inputTokens" | "cachedTokens" | "outputTokens" | "settledAt"
  > & { model?: string },
): Promise<void> {
  await db.update(paidCall).set(set).where(eq(paidCall.id, id));
}

/** True the first time this month's notice of this level is recorded. */
export async function insertBudgetNotice(
  db: DbExecutor,
  line: BudgetLine,
  month: string,
  level: "warning" | "reached",
): Promise<boolean> {
  const rows = await db
    .insert(budgetNotice)
    .values({ line, month, level })
    .onConflictDoNothing()
    .returning({ month: budgetNotice.month });
  return rows.length === 1;
}

/** A raised budget may be warned about again this month. */
export async function clearBudgetNotices(
  db: DbExecutor,
  line: BudgetLine,
  month: string,
): Promise<void> {
  await db
    .delete(budgetNotice)
    .where(and(eq(budgetNotice.line, line), eq(budgetNotice.month, month)));
}

export interface SpendLine {
  purpose: string;
  model: string;
  calls: number;
  costMicroUsd: number;
}

export async function selectSpendLines(
  db: DbExecutor,
  line: BudgetLine,
  since: Date,
): Promise<SpendLine[]> {
  const cost = sql<string>`SUM(COALESCE(${paidCall.costMicroUsd}, ${paidCall.reservedMicroUsd}))`;
  const rows = await db
    .select({ purpose: paidCall.purpose, model: paidCall.model, calls: count(), cost })
    .from(paidCall)
    .where(and(inLine(line), gte(paidCall.createdAt, since)))
    .groupBy(paidCall.purpose, paidCall.model)
    .orderBy(asc(paidCall.purpose), asc(paidCall.model));
  return rows.map(({ cost: c, ...r }) => ({ ...r, costMicroUsd: Number(c) }));
}

export interface QuestionCounts {
  asked: number;
  answered: number;
  notCovered: number;
  failed: number;
  people: number;
}

export async function selectCounts(db: DbExecutor, since: Date): Promise<QuestionCounts> {
  const [row] = await db
    .select({
      asked: count(),
      answered: sql<number>`COUNT(*) FILTER (WHERE ${question.answered})::int`,
      notCovered: sql<number>`COUNT(*) FILTER (WHERE NOT ${question.answered})::int`,
      failed: sql<number>`COUNT(*) FILTER (WHERE ${question.status} = 'failed')::int`,
      people: sql<number>`COUNT(DISTINCT ${question.authorId})::int`,
    })
    .from(question)
    .where(gte(question.createdAt, since));
  return row!;
}
