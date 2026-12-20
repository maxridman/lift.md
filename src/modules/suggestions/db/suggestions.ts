import { and, asc, desc, eq, ilike, inArray, or, type SQL, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import type { SuggestionKind, SuggestionStatus } from "../engine/suggestions";
import { attachment, comment, request, vote } from "./schema";

/** Data access for improvement requests (ADR-100). Only this module touches the suggestions schema. */
export type RequestRow = typeof request.$inferSelect;
export type CommentRow = typeof comment.$inferSelect;

export interface RequestListRow extends RequestRow {
  votes: number;
  comments: number;
  /** The reader supports it. */
  voted: boolean;
}

export async function insertRequest(
  db: DbExecutor,
  row: Omit<typeof request.$inferInsert, "number">,
): Promise<number> {
  const [created] = await db.insert(request).values(row).returning({ number: request.number });
  return created!.number;
}

export async function selectRequest(
  db: DbExecutor,
  id: string,
  opts: { lock?: boolean } = {},
): Promise<RequestRow | undefined> {
  const query = db.select().from(request).where(eq(request.id, id));
  const [row] = await (opts.lock ? query.for("update") : query);
  return row;
}

export async function updateRequestStatus(
  db: DbExecutor,
  id: string,
  set: Pick<RequestRow, "status" | "plannedVersion" | "declineReason" | "duplicateOf">,
  by: string,
  at: Date,
): Promise<void> {
  await db
    .update(request)
    .set({ ...set, updatedBy: by, updatedAt: at, version: sql`${request.version} + 1` })
    .where(eq(request.id, id));
}

export interface RequestFilter {
  statuses?: readonly SuggestionStatus[];
  kind?: SuggestionKind;
  authorId?: string;
  /** Words in the title or the proposal. */
  q?: string;
  ids?: readonly string[];
  number?: number;
  numbers?: readonly number[];
}

const escapeLike = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Requests with their support and comment counts, newest first. */
export async function selectRequests(
  db: DbExecutor,
  filter: RequestFilter,
  readerId: string | null,
  limit: number,
): Promise<RequestListRow[]> {
  if (filter.ids && filter.ids.length === 0) return [];
  if (filter.numbers && filter.numbers.length === 0) return [];
  const where: SQL[] = [];
  if (filter.statuses?.length) where.push(inArray(request.status, [...filter.statuses]));
  if (filter.kind) where.push(eq(request.kind, filter.kind));
  if (filter.authorId) where.push(eq(request.authorId, filter.authorId));
  if (filter.ids) where.push(inArray(request.id, [...filter.ids]));
  if (filter.number !== undefined) where.push(eq(request.number, filter.number));
  if (filter.numbers) where.push(inArray(request.number, [...filter.numbers]));
  if (filter.q) {
    const like = `%${escapeLike(filter.q)}%`;
    where.push(or(ilike(request.title, like), ilike(request.proposalText, like))!);
  }
  const rows = await db
    .select({
      row: request,
      votes: sql<number>`(SELECT count(*) FROM ${vote} WHERE ${vote.requestId} = ${request.id})::int`,
      comments: sql<number>`(SELECT count(*) FROM ${comment} WHERE ${comment.requestId} = ${request.id})::int`,
      voted: readerId
        ? sql<boolean>`EXISTS (SELECT 1 FROM ${vote} WHERE ${vote.requestId} = ${request.id} AND ${vote.userId} = ${readerId})`
        : sql<boolean>`false`,
    })
    .from(request)
    .where(where.length ? and(...where) : undefined)
    .orderBy(desc(request.createdAt), desc(request.number))
    .limit(limit);
  return rows.map((r) => ({ ...r.row, votes: r.votes, comments: r.comments, voted: r.voted }));
}

/** How many requests are in each status. */
export async function countByStatus(db: DbExecutor): Promise<Map<SuggestionStatus, number>> {
  const rows = await db
    .select({ status: request.status, n: sql<number>`count(*)::int` })
    .from(request)
    .groupBy(request.status);
  return new Map(rows.map((r) => [r.status as SuggestionStatus, r.n]));
}

export async function insertComment(
  db: DbExecutor,
  row: typeof comment.$inferInsert,
): Promise<void> {
  await db.insert(comment).values(row);
}

export async function selectComments(
  db: DbExecutor,
  requestId: string,
  limit: number,
): Promise<CommentRow[]> {
  return db
    .select()
    .from(comment)
    .where(eq(comment.requestId, requestId))
    .orderBy(asc(comment.createdAt), asc(comment.id))
    .limit(limit);
}

/** True when this support is new. */
export async function insertVote(
  db: DbExecutor,
  requestId: string,
  userId: string,
  at: Date,
): Promise<boolean> {
  const added = await db
    .insert(vote)
    .values({ requestId, userId, createdAt: at })
    .onConflictDoNothing()
    .returning({ userId: vote.userId });
  return added.length > 0;
}

/** True when there was support to take back. */
export async function deleteVote(
  db: DbExecutor,
  requestId: string,
  userId: string,
): Promise<boolean> {
  const removed = await db
    .delete(vote)
    .where(and(eq(vote.requestId, requestId), eq(vote.userId, userId)))
    .returning({ userId: vote.userId });
  return removed.length > 0;
}

export async function insertAttachments(
  db: DbExecutor,
  requestId: string,
  fileIds: readonly string[],
): Promise<void> {
  if (fileIds.length === 0) return;
  await db.insert(attachment).values(fileIds.map((fileId) => ({ requestId, fileId })));
}

export async function selectAttachmentIds(db: DbExecutor, requestId: string): Promise<string[]> {
  const rows = await db
    .select({ fileId: attachment.fileId })
    .from(attachment)
    .where(eq(attachment.requestId, requestId));
  return rows.map((r) => r.fileId);
}

/** Which of these files a request already holds. */
export async function selectAttachedAmong(
  db: DbExecutor,
  fileIds: readonly string[],
): Promise<string[]> {
  if (fileIds.length === 0) return [];
  const rows = await db
    .select({ fileId: attachment.fileId })
    .from(attachment)
    .where(inArray(attachment.fileId, [...fileIds]));
  return rows.map((r) => r.fileId);
}
