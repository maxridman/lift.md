import { and, count, desc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import {
  type CallFailure,
  type CallLocale,
  MAX_CALL_SECONDS,
  MAX_LINKS,
  OPEN_STATUSES,
} from "../engine/limits";
import { call, engine, lookup, person, settings, unanswered } from "./schema";

/** Data access for the voice secretary (ADR-123). Only this module touches the secretary schema. */
export type SettingsRow = typeof settings.$inferSelect;
export type PersonRow = typeof person.$inferSelect;
export type EngineRow = typeof engine.$inferSelect;
export type CallRow = typeof call.$inferSelect;
export type LinkRow = (typeof lookup.$inferSelect)["links"][number];
export type LookupRow = Pick<typeof lookup.$inferInsert, "callId" | "tool" | "outcome" | "links">;

const open = inArray(call.status, [...OPEN_STATUSES]);

export async function selectSettings(
  db: DbExecutor,
  options: { lock?: boolean } = {},
): Promise<SettingsRow> {
  const query = db.select().from(settings).where(eq(settings.id, 1));
  const [row] = await (options.lock ? query.for("update") : query);
  if (!row) throw new Error("secretary.settings has no row (migration 0133)");
  return row;
}

type SettingsChange = Omit<SettingsRow, "id" | "version" | "voiceId">;
export async function updateSettings(db: DbExecutor, change: SettingsChange): Promise<void> {
  await db
    .update(settings)
    .set({ ...change, version: sql`${settings.version} + 1` })
    .where(eq(settings.id, 1));
}

export async function selectPerson(db: DbExecutor, userId: string): Promise<PersonRow | null> {
  const [row] = await db.select().from(person).where(eq(person.userId, userId));
  return row ?? null;
}

export async function selectPeople(db: DbExecutor): Promise<PersonRow[]> {
  return db.select().from(person);
}

/** Saves the format if `version` is still the stored one (0: none yet). */
export async function savePersonRow(
  db: DbExecutor,
  row: Omit<PersonRow, "version">,
  version: number,
): Promise<boolean> {
  if (version === 0) {
    const added = await db
      .insert(person)
      .values(row)
      .onConflictDoNothing()
      .returning({ id: person.userId });
    return added.length === 1;
  }
  const { userId, ...change } = row;
  const saved = await db
    .update(person)
    .set({ ...change, version: version + 1 })
    .where(and(eq(person.userId, userId), eq(person.version, version)))
    .returning({ id: person.userId });
  return saved.length === 1;
}

/** Back to "as for everyone"; false when the row has changed since `version`. */
export async function deletePersonRow(
  db: DbExecutor,
  userId: string,
  version: number,
): Promise<boolean> {
  const gone = await db
    .delete(person)
    .where(and(eq(person.userId, userId), eq(person.version, version)))
    .returning({ id: person.userId });
  return gone.length === 1;
}

export async function selectEngine(
  db: DbExecutor,
  by: { locale: CallLocale } | { engineId: string },
): Promise<EngineRow | null> {
  const [row] = await db
    .select()
    .from(engine)
    .where("locale" in by ? eq(engine.locale, by.locale) : eq(engine.engineId, by.engineId));
  return row ?? null;
}

export async function saveEngineRow(db: DbExecutor, row: EngineRow): Promise<void> {
  await db
    .insert(engine)
    .values(row)
    .onConflictDoUpdate({ target: engine.locale, set: { ...row } });
}

export async function insertCall(
  db: DbExecutor,
  row: Pick<CallRow, "id" | "userId" | "sessionId" | "locale" | "createdAt">,
): Promise<void> {
  await db.insert(call).values(row);
}

export async function countCalls(db: DbExecutor, userId: string, since: Date): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(call)
    .where(and(eq(call.userId, userId), gte(call.createdAt, since)));
  return row?.n ?? 0;
}

export async function selectCall(db: DbExecutor, id: string): Promise<CallRow | null> {
  const [row] = await db.select().from(call).where(eq(call.id, id));
  return row ?? null;
}

export async function selectOpenCallIds(db: DbExecutor, userId: string): Promise<string[]> {
  const rows = await db
    .select({ id: call.id })
    .from(call)
    .where(and(eq(call.userId, userId), open));
  return rows.map((r) => r.id);
}

/** Writes down which held money is this call's; false when the call was given up meanwhile. */
export async function markPaid(db: DbExecutor, id: string, paidCallId: string): Promise<boolean> {
  const rows = await db
    .update(call)
    .set({ paidCallId })
    .where(and(eq(call.id, id), eq(call.status, "requested")))
    .returning({ id: call.id });
  return rows.length === 1;
}

/** One writer at a time for a call's lookups. */
export async function lockCall(db: DbExecutor, id: string): Promise<void> {
  await db.select({ id: call.id }).from(call).where(eq(call.id, id)).for("update");
}

/** The line is there; false when the call was given up meanwhile. */
export async function markReady(
  db: DbExecutor,
  id: string,
  line: Pick<CallRow, "conversationId" | "engineId" | "token" | "greeting">,
): Promise<boolean> {
  const rows = await db
    .update(call)
    .set({ ...line, status: "ready" })
    .where(and(eq(call.id, id), eq(call.status, "requested")))
    .returning({ id: call.id });
  return rows.length === 1;
}

/** Hands the token out once and erases it. */
export async function takeToken(
  db: DbExecutor,
  id: string,
  userId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ token: call.token })
    .from(call)
    .where(and(eq(call.id, id), eq(call.userId, userId), isNotNull(call.token)))
    .for("update");
  if (!row) return null;
  await db.update(call).set({ token: null }).where(eq(call.id, id));
  return row.token;
}

/** The provider has connected for this conversation. A second connection finds the call live. */
export async function markLive(
  db: DbExecutor,
  line: { conversationId: string; engineId: string },
  now: Date,
  notBefore: Date,
): Promise<CallRow | null> {
  const [row] = await db
    .update(call)
    .set({ status: "live", token: null, startedAt: sql`coalesce(${call.startedAt}, ${now})` })
    .where(
      and(
        eq(call.conversationId, line.conversationId),
        eq(call.engineId, line.engineId),
        inArray(call.status, ["ready", "live"]),
        gte(call.createdAt, notBefore),
      ),
    )
    .returning();
  return row ?? null;
}

/**
 * Ends an open call; null when it had ended already. A call whose pass was
 * taken counts from its start even if our service never heard of it: the
 * provider may have been talking.
 */
export async function closeCall(
  db: DbExecutor,
  id: string,
  end: { failure: CallFailure | null; now: Date },
): Promise<CallRow | null> {
  const [row] = await db
    .update(call)
    .set({
      status: end.failure ? "failed" : "ended",
      failure: end.failure,
      token: null,
      endedAt: end.now,
      seconds: sql`CASE WHEN ${call.startedAt} IS NULL AND NOT (${call.status} = 'ready' AND ${call.token} IS NULL) THEN 0 ELSE greatest(0, least(${MAX_CALL_SECONDS}, ceil(extract(epoch FROM ${end.now}::timestamptz - coalesce(${call.startedAt}, ${call.createdAt})))))::integer END`,
    })
    .where(and(eq(call.id, id), open))
    .returning();
  return row ?? null;
}

export async function countQuestion(db: DbExecutor, id: string): Promise<void> {
  await db
    .update(call)
    .set({ questions: sql`${call.questions} + 1` })
    .where(eq(call.id, id));
}

export async function insertLookup(db: DbExecutor, row: LookupRow): Promise<void> {
  const next = db
    .select({ n: sql<number>`coalesce(max(${lookup.seq}), 0) + 1` })
    .from(lookup)
    .where(eq(lookup.callId, row.callId));
  await db.insert(lookup).values({ ...row, seq: sql`(${next})` });
}

/** The records a call has opened, latest first, each once. */
export async function selectLinks(db: DbExecutor, callId: string): Promise<LinkRow[]> {
  const rows = await db
    .select({ links: lookup.links })
    .from(lookup)
    .where(eq(lookup.callId, callId))
    .orderBy(desc(lookup.seq))
    .limit(MAX_LINKS);
  const seen = new Map<string, LinkRow>();
  for (const link of rows.flatMap((r) => r.links)) {
    if (!seen.has(link.id)) seen.set(link.id, link);
  }
  return [...seen.values()].slice(0, MAX_LINKS);
}

export async function insertUnanswered(
  db: DbExecutor,
  row: typeof unanswered.$inferInsert,
): Promise<void> {
  await db.insert(unanswered).values(row);
}

export async function selectUnanswered(db: DbExecutor, limit: number) {
  return db.select().from(unanswered).orderBy(desc(unanswered.createdAt)).limit(limit);
}

export async function selectCallTotals(
  db: DbExecutor,
  since: Date,
): Promise<{ calls: number; seconds: number; questions: number }> {
  const [row] = await db
    .select({
      calls: sql<number>`count(*)::int`,
      seconds: sql<number>`coalesce(sum(${call.seconds}), 0)::int`,
      questions: sql<number>`coalesce(sum(${call.questions}), 0)::int`,
    })
    .from(call)
    .where(and(gte(call.createdAt, since), isNotNull(call.startedAt)));
  return row ?? { calls: 0, seconds: 0, questions: 0 };
}

/** Calls left open: asked for and never connected, or lost with the voice service. */
export async function selectLostCalls(
  db: DbExecutor,
  before: { requested: Date; any: Date },
): Promise<Pick<CallRow, "id" | "status">[]> {
  return db
    .select({ id: call.id, status: call.status })
    .from(call)
    .where(
      and(
        open,
        sql`${call.createdAt} < CASE WHEN ${call.status} = 'requested' THEN ${before.requested}::timestamptz ELSE ${before.any}::timestamptz END`,
      ),
    );
}

export async function deleteOld(db: DbExecutor, before: Date): Promise<number> {
  const calls = await db
    .delete(call)
    .where(and(lt(call.createdAt, before), sql`NOT (${open})`))
    .returning({ id: call.id });
  const questions = await db
    .delete(unanswered)
    .where(lt(unanswered.createdAt, before))
    .returning({ id: unanswered.id });
  return calls.length + questions.length;
}
