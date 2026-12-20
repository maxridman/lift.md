import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  assertAttachable,
  describeFiles,
  type FileSummary,
  type UploadPolicy,
} from "@/modules/documents";
import { listPermissionHolders } from "@/modules/identity";
import { notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { type Db, type DbExecutor, inTransaction, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "@/platform/problem";

import {
  countByStatus,
  type CommentRow,
  deleteVote,
  insertAttachments,
  insertComment,
  insertRequest,
  insertVote,
  type RequestListRow,
  selectAttachedAmong,
  selectAttachmentIds,
  selectComments,
  selectRequest,
  selectRequests,
  updateRequestStatus,
} from "../db/suggestions";
import {
  OPEN_STATUSES,
  statusFields,
  statusProblem,
  SUGGESTION_STATUSES,
  type SuggestionStatus,
} from "../engine/suggestions";
import {
  commentSuggestionSchema,
  listSuggestionsSchema,
  setSuggestionStatusSchema,
  submitSuggestionSchema,
  suggestionIdSchema,
  voteSuggestionSchema,
} from "../schemas";

/*
 * Improvement requests (ADR-100 part C). Every staff member sends requests,
 * sees everyone's (they are about work, not private) and supports others';
 * the author and the Global Admin (suggestions.manage) talk in comments; only
 * the Global Admin moves a request through its statuses. Each change writes
 * an audit row in the same transaction; the author hears of every step, the
 * Global Admin of every new request and the author's replies (through the
 * worker, since the author may not list who manages).
 */

const SUBMIT = "suggestions.submit" as const;
const MANAGE = "suggestions.manage" as const;
const COMMENTS_SHOWN = 500;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

/** Screenshots, documents and voice notes sent with a request (ADR-022 uploads). */
export const SUGGESTION_FILES: UploadPolicy = {
  ownerModule: "suggestions",
  permission: SUBMIT,
  allowedTypes: ["jpg", "png", "webp", "heic", "pdf", "mp4", "mov", "m4a", "webm"],
};

/** `suggestions.request.notice.v1`: a new request, or the author's reply, for the Global Admin. */
export const SUGGESTION_NOTICE = "suggestions.request.notice.v1";
export const SUGGESTION_NOTICE_SUBSCRIBER = "suggestions.notify-managers";

const noticePayload = z.object({
  requestId: z.uuid(),
  number: z.number().int().min(1),
  title: z.string().min(1).max(200),
  kind: z.enum(["new", "reply"]),
  by: z.uuid(),
});

export type Suggestion = RequestListRow;

export interface SuggestionDetail {
  request: Suggestion;
  comments: CommentRow[];
  files: FileSummary[];
}

async function requestOrNotFound(db: DbExecutor, id: string, lock = false) {
  const row = await selectRequest(db, id, { lock });
  if (!row) throw new NotFound();
  return row;
}

/** Sends a request; the files must be the sender's own uploads for it, not yet on another request. */
export async function submitSuggestion(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof submitSuggestionSchema>,
  deps: Deps = {},
): Promise<{ id: string; number: number }> {
  authorize(ctx, SUBMIT);
  const data = submitSuggestionSchema.parse(input);
  const by = actingUser(ctx, SUBMIT);
  const role = ctx.kind === "user" ? ctx.role : (ctx.onBehalfOfRole ?? "unknown");
  const fileIds = [...new Set(data.fileIds)];
  const at = clock(deps);
  const id = newId(at);
  const number = await inTransaction(db, async (tx) => {
    await assertAttachable(tx, ctx, { fileIds }, SUGGESTION_FILES);
    if ((await selectAttachedAmong(tx, fileIds)).length) {
      throw new Conflict("file_already_attached", [
        { path: "fileIds", code: "file_already_attached" },
      ]);
    }
    const n = await insertRequest(tx, {
      id,
      kind: data.kind,
      pagePath: data.pagePath,
      pageLabel: data.pageLabel,
      title: data.title,
      currentText: data.currentText,
      proposalText: data.proposalText,
      benefitText: data.benefitText,
      urgency: data.urgency,
      authorId: by,
      authorRole: role,
      createdAt: at,
      updatedBy: by,
      updatedAt: at,
    });
    await insertAttachments(tx, id, fileIds).catch((error: unknown) => {
      // Two requests sent at once with the same file: the second one loses on the key.
      if (postgresError(error)?.constraint === "attachment_pkey") {
        throw new Conflict("file_already_attached", [
          { path: "fileIds", code: "file_already_attached" },
        ]);
      }
      throw error;
    });
    await recordAudit(tx, ctx, {
      action: "suggestions.request.submit",
      entityType: "suggestion",
      entityId: id,
      before: null,
      after: {
        number: n,
        kind: data.kind,
        pagePath: data.pagePath,
        urgency: data.urgency,
        files: fileIds.length,
      },
    });
    await emit(tx, ctx, {
      type: SUGGESTION_NOTICE,
      aggregateType: "suggestion",
      aggregateId: id,
      payload: { requestId: id, number: n, title: data.title, kind: "new", by },
    });
    return n;
  });
  return { id, number };
}

/** Requests, newest first: everyone's, or the reader's own. "open" means not yet done, declined or a duplicate. */
export async function listSuggestions(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listSuggestionsSchema> = {},
): Promise<Suggestion[]> {
  authorize(ctx, SUBMIT);
  const data = listSuggestionsSchema.parse(input);
  const reader = ctx.kind === "user" ? ctx.userId : null;
  const statuses: readonly SuggestionStatus[] | undefined =
    data.status === "any" ? undefined : data.status === "open" ? OPEN_STATUSES : [data.status];
  if (data.side === "mine" && !reader) return [];
  return selectRequests(
    db,
    {
      statuses,
      kind: data.kind,
      authorId: data.side === "mine" ? (reader ?? undefined) : undefined,
      q: data.q || undefined,
    },
    reader,
    data.limit,
  );
}

/** One request with its comments and files. */
export async function getSuggestion(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof suggestionIdSchema>,
): Promise<SuggestionDetail> {
  authorize(ctx, SUBMIT);
  const { id } = suggestionIdSchema.parse(input);
  const reader = ctx.kind === "user" ? ctx.userId : null;
  const [row] = await selectRequests(db, { ids: [id] }, reader, 1);
  if (!row) throw new NotFound();
  const [comments, fileIds] = await Promise.all([
    selectComments(db, id, COMMENTS_SHOWN),
    selectAttachmentIds(db, id),
  ]);
  const files = await describeFiles(db, ctx, { fileIds }, SUGGESTION_FILES);
  return { request: row, comments, files };
}

/** How many requests are in each status, for the Global Admin's window. */
export async function countSuggestions(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<Record<SuggestionStatus, number>> {
  authorize(ctx, MANAGE);
  const counts = await countByStatus(db);
  return Object.fromEntries(SUGGESTION_STATUSES.map((s) => [s, counts.get(s) ?? 0])) as Record<
    SuggestionStatus,
    number
  >;
}

/** "+1, I need this too", or taking it back. Not on one's own request. */
export async function supportSuggestion(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof voteSuggestionSchema>,
  deps: Deps = {},
): Promise<{ changed: boolean }> {
  authorize(ctx, SUBMIT);
  const data = voteSuggestionSchema.parse(input);
  const by = actingUser(ctx, SUBMIT);
  return inTransaction(db, async (tx) => {
    const row = await requestOrNotFound(tx, data.id);
    if (row.authorId === by) throw new Conflict("own_request");
    const changed = data.support
      ? await insertVote(tx, data.id, by, clock(deps))
      : await deleteVote(tx, data.id, by);
    if (changed) {
      await recordAudit(tx, ctx, {
        action: data.support ? "suggestions.request.support" : "suggestions.request.unsupport",
        entityType: "suggestion",
        entityId: data.id,
      });
    }
    return { changed };
  });
}

/** A comment by the author or the Global Admin; the other side hears of it. */
export async function commentSuggestion(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof commentSuggestionSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, SUBMIT);
  const data = commentSuggestionSchema.parse(input);
  const by = actingUser(ctx, SUBMIT);
  const at = clock(deps);
  const id = newId(at);
  await inTransaction(db, async (tx) => {
    const row = await requestOrNotFound(tx, data.id, false);
    const manager = can(ctx, MANAGE);
    const author = row.authorId === by;
    if (!author && !manager) throw new Forbidden(MANAGE);
    await insertComment(tx, {
      id,
      requestId: row.id,
      authorId: by,
      body: data.body,
      createdAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "suggestions.request.comment",
      entityType: "suggestion",
      entityId: row.id,
      before: null,
      after: { commentId: id, length: data.body.length },
    });
    if (!author) {
      await notifyUsers(tx, ctx, {
        template: "suggestions.request.comment",
        userIds: [row.authorId],
        data: { requestId: row.id, number: row.number, title: row.title },
      });
    } else {
      await emit(tx, ctx, {
        type: SUGGESTION_NOTICE,
        aggregateType: "suggestion",
        aggregateId: row.id,
        payload: { requestId: row.id, number: row.number, title: row.title, kind: "reply", by },
      });
    }
  });
  return { id };
}

/**
 * The Global Admin moves a request on (any status to any other, so a step
 * can be undone). Declined needs a reason, Duplicate the other request's
 * number; a form older than the request is refused (`stale`).
 */
export async function setSuggestionStatus(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof setSuggestionStatusSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = setSuggestionStatusSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  await inTransaction(db, async (tx) => {
    const row = await requestOrNotFound(tx, data.id, true);
    if (row.version !== data.version) throw new Conflict("stale");
    let duplicateOf: string | null = null;
    if (data.status === "duplicate" && data.duplicateOfNumber) {
      const [other] = await selectRequests(tx, { number: data.duplicateOfNumber }, null, 1);
      if (!other) {
        throw new ValidationFailed([{ path: "duplicateOfNumber", code: "not_found" }]);
      }
      // A duplicate of a duplicate points at the original, so no chain or loop forms.
      duplicateOf =
        other.status === "duplicate" && other.duplicateOf ? other.duplicateOf : other.id;
    }
    const change = {
      status: data.status,
      plannedVersion: data.plannedVersion,
      declineReason: data.declineReason,
      duplicateOf,
    };
    const current = {
      status: row.status as SuggestionStatus,
      plannedVersion: row.plannedVersion,
      declineReason: row.declineReason,
      duplicateOf: row.duplicateOf,
    };
    const problem = statusProblem(current, row.id, change);
    if (problem === "same_status") throw new Conflict("same_status");
    if (problem) {
      const path = problem === "reason_required" ? "declineReason" : "duplicateOfNumber";
      throw new ValidationFailed([{ path, code: problem }]);
    }
    const set = statusFields(change);
    await updateRequestStatus(tx, row.id, set, by, clock(deps));
    await recordAudit(tx, ctx, {
      action: "suggestions.request.status",
      entityType: "suggestion",
      entityId: row.id,
      before: {
        status: row.status,
        plannedVersion: row.plannedVersion,
        declineReason: row.declineReason,
        duplicateOf: row.duplicateOf,
      },
      after: set,
    });
    if (row.authorId !== by) {
      await notifyUsers(tx, ctx, {
        template: "suggestions.request.status",
        userIds: [row.authorId],
        data: { requestId: row.id, number: row.number, title: row.title, status: set.status },
      });
    }
  });
}

/**
 * The requests behind a CRM version's changes, for "suggested by" in News
 * (ADR-100): number, title and author. Unknown numbers are left out.
 */
export async function findSuggestionsByNumber(
  db: DbExecutor,
  ctx: ActorContext,
  input: { numbers: readonly number[] },
): Promise<{ id: string; number: number; title: string; authorId: string }[]> {
  authorize(ctx, SUBMIT);
  const numbers = z.array(z.number().int().min(1)).max(200).parse(input.numbers);
  const rows = await selectRequests(db, { numbers }, null, numbers.length || 1);
  return rows.map((r) => ({ id: r.id, number: r.number, title: r.title, authorId: r.authorId }));
}

/**
 * Worker side of `suggestions.request.notice.v1` (`suggestions.notify-managers`):
 * tells the Global Admins (suggestions.manage), except the one who caused it,
 * once per event.
 */
export async function notifySuggestionManagers(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; payload: unknown },
): Promise<"notified" | "duplicate"> {
  authorize(ctx, MANAGE);
  const data = noticePayload.parse(job.payload);
  return inTransaction(db, async (tx) => {
    if (!(await markProcessed(tx, SUGGESTION_NOTICE_SUBSCRIBER, job.eventId))) return "duplicate";
    const holders = await listPermissionHolders(tx, ctx, { permission: MANAGE });
    await notifyUsers(tx, ctx, {
      template: data.kind === "new" ? "suggestions.request.new" : "suggestions.request.reply",
      userIds: holders.filter((id) => id !== data.by),
      data: { requestId: data.requestId, number: data.number, title: data.title },
    });
    return "notified";
  });
}
