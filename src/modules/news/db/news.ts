import { and, desc, eq, inArray, type SQL, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { PostKind, PostStatus } from "../engine/news";
import { post, read } from "./schema";

/** Data access for news (ADR-100). Only this module touches the news schema. */
export type PostRow = typeof post.$inferSelect;

export async function insertPost(db: DbExecutor, row: typeof post.$inferInsert): Promise<void> {
  await db.insert(post).values(row);
}

export async function selectPost(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<PostRow | null> {
  const q = db.select().from(post).where(eq(post.id, id));
  const [row] = await (opts.lock ? q.for("update") : q);
  return row ?? null;
}

export async function updatePost(
  db: DbExecutor,
  id: string,
  set: Partial<Omit<typeof post.$inferInsert, "id" | "authorId" | "createdAt" | "version">>,
): Promise<void> {
  await db
    .update(post)
    .set({ ...set, version: sql`${post.version} + 1` })
    .where(eq(post.id, id));
}

export interface PostFilter {
  statuses?: readonly PostStatus[];
  kind?: PostKind;
  /** Only this author's posts. */
  authorId?: string;
}

export async function selectPosts(
  db: DbExecutor,
  filter: PostFilter,
  limit: number,
): Promise<PostRow[]> {
  const where: SQL[] = [];
  if (filter.statuses) {
    if (filter.statuses.length === 0) return [];
    where.push(inArray(post.status, [...filter.statuses]));
  }
  if (filter.kind) where.push(eq(post.kind, filter.kind));
  if (filter.authorId) where.push(eq(post.authorId, filter.authorId));
  return db
    .select()
    .from(post)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(sql`coalesce(${post.publishedAt}, ${post.updatedAt})`), desc(post.id))
    .limit(limit);
}

export async function countPosts(db: DbExecutor, status: PostStatus): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(post)
    .where(eq(post.status, status));
  return row?.n ?? 0;
}

/** The keys among `keys` this person has read. */
export async function selectReadKeys(
  db: DbExecutor,
  userId: string,
  keys: readonly string[],
): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await db
    .select({ key: read.itemKey })
    .from(read)
    .where(and(eq(read.userId, userId), inArray(read.itemKey, [...keys])));
  return new Set(rows.map((r) => r.key));
}

/** True for each key that is newly read. */
export async function insertReads(
  db: DbExecutor,
  userId: string,
  keys: readonly string[],
  at: Date,
): Promise<string[]> {
  if (keys.length === 0) return [];
  const rows = await db
    .insert(read)
    .values(keys.map((itemKey) => ({ userId, itemKey, readAt: at })))
    .onConflictDoNothing()
    .returning({ key: read.itemKey });
  return rows.map((r) => r.key);
}

/** Who has read one item, oldest first. */
export async function selectReaders(
  db: DbExecutor,
  itemKey: string,
): Promise<{ userId: string; readAt: Date }[]> {
  return db
    .select({ userId: read.userId, readAt: read.readAt })
    .from(read)
    .where(eq(read.itemKey, itemKey))
    .orderBy(read.readAt);
}
