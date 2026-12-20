import { and, asc, count, eq, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { note } from "./schema";

/** Data access for company notes (ADR-100 step 6). Only this module touches the help schema. */
export type NoteRow = typeof note.$inferSelect;

export async function insertNote(db: DbExecutor, row: typeof note.$inferInsert): Promise<void> {
  await db.insert(note).values(row);
}

export async function selectNote(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<NoteRow | null> {
  const q = db.select().from(note).where(eq(note.id, id));
  const [row] = await (opts.lock ? q.for("update") : q);
  return row ?? null;
}

export async function updateNote(
  db: DbExecutor,
  id: string,
  set: Partial<
    Omit<typeof note.$inferInsert, "id" | "articleId" | "authorId" | "createdAt" | "version">
  >,
): Promise<void> {
  await db
    .update(note)
    .set({ ...set, version: sql`${note.version} + 1` })
    .where(eq(note.id, id));
}

/** An article's active notes, oldest first (the order they were written). */
export async function selectActiveNotes(db: DbExecutor, articleId: string): Promise<NoteRow[]> {
  return db
    .select()
    .from(note)
    .where(and(eq(note.articleId, articleId), eq(note.status, "active")))
    .orderBy(asc(note.createdAt), asc(note.id));
}

export async function countActiveNotes(db: DbExecutor, articleId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(note)
    .where(and(eq(note.articleId, articleId), eq(note.status, "active")));
  return row?.n ?? 0;
}

/** Serializes new notes on one article (to the end of the transaction), so the cap holds. */
export async function lockArticleNotes(db: DbExecutor, articleId: string): Promise<void> {
  await db.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`help.note:${articleId}`}))`);
}
