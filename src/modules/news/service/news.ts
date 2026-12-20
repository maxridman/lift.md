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
import { findSuggestionsByNumber } from "@/modules/suggestions";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import { type Db, type DbExecutor, inTransaction } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  countPosts,
  insertPost,
  insertReads,
  type PostRow,
  selectPost,
  selectPosts,
  selectReaders,
  selectReadKeys,
  updatePost,
} from "../db/news";
import {
  cleanText,
  type FeedEntry,
  latestRelease,
  type LocalText,
  localText,
  mergeFeed,
  nextStatus,
  type PostStatus,
  postKey,
  type Release,
  releaseKey,
} from "../engine/news";
import { RELEASES } from "../releases";
import {
  archivePostSchema,
  declinePostSchema,
  listNewsSchema,
  listPostsSchema,
  markReadSchema,
  postIdSchema,
  savePostSchema,
} from "../schemas";

/*
 * News (ADR-100 part B). Everyone reads the same feed: CRM version notes
 * (code, `releases/`) and published company posts. Global Admin, Admin and
 * Management (news.publish) publish; everyone else (news.propose) proposes
 * and a publisher publishes or declines. Important posts stay pinned, collect
 * "I have read it" and reach the bell and Telegram once. Every change to a
 * post is audited in its transaction; a read mark is the reader's own state
 * and is audited only for Important posts (the acknowledgement counts).
 */

const READ = "news.read" as const;
const PROPOSE = "news.propose" as const;
const PUBLISH = "news.publish" as const;

export interface Deps {
  now?: () => Date;
  releases?: readonly Release[];
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();
const releasesOf = (deps: Deps) => deps.releases ?? RELEASES;
const day = (d: Date) => d.toISOString().slice(0, 10);

/** The picture of a news item (ADR-022 uploads). */
export const NEWS_IMAGES: UploadPolicy = {
  ownerModule: "news",
  permission: PROPOSE,
  allowedTypes: ["jpg", "png", "webp", "heic"],
};
/** Describing a post's picture needs only the right to read news, not to propose it. */
const READ_IMAGES = { ownerModule: "news", permission: READ } as const;

/** `news.post.proposed.v1`: a proposal waits for a publisher. */
export const NEWS_NOTICE = "news.post.proposed.v1";
export const NEWS_NOTICE_SUBSCRIBER = "news.notify-publishers";

const noticePayload = z.object({
  postId: z.uuid(),
  title: z.string().min(1).max(200),
  by: z.uuid(),
});

export type NewsPost = PostRow;
/** A published post in the feed: its publish time is always set. */
export type FeedNewsPost = Omit<PostRow, "publishedAt"> & { publishedAt: Date };
export type NewsEntry = FeedEntry<FeedNewsPost>;

/** A title for notices: the first written language, Romanian first. */
const noticeTitle = (title: LocalText) => localText(title, "ro").slice(0, 200);

/** Who may open a post: published for everyone; a draft for its author; else author or publisher. */
function mayOpen(ctx: ActorContext, row: PostRow, by: string | null): boolean {
  if (row.status === "published") return true;
  if (row.authorId === by) return true;
  return row.status !== "draft" && can(ctx, PUBLISH);
}

async function postOrNotFound(db: DbExecutor, ctx: ActorContext, id: string, lock = false) {
  const row = await selectPost(db, id, { lock });
  const by = ctx.kind === "user" ? ctx.userId : null;
  if (!row || !mayOpen(ctx, row, by)) throw new NotFound();
  return row;
}

/** The feed: versions and published posts, pinned Important first, with the reader's unread keys. */
export async function listNews(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listNewsSchema> = {},
  deps: Deps = {},
): Promise<{ entries: NewsEntry[]; unread: string[] }> {
  authorize(ctx, READ);
  const data = listNewsSchema.parse(input);
  const by = actingUser(ctx, READ);
  const releases = data.type === "all" || data.type === "release" ? releasesOf(deps) : [];
  const posts =
    data.type === "release"
      ? []
      : await selectPosts(
          db,
          { statuses: ["published"], kind: data.type === "all" ? undefined : data.type },
          data.limit,
        );
  const feed = mergeFeed(
    releases,
    posts.map((p) => ({ ...p, publishedAt: p.publishedAt ?? p.updatedAt })),
    day(clock(deps)),
  ).slice(0, data.limit);
  const read = await selectReadKeys(
    db,
    by,
    feed.map((e) => e.key),
  );
  return { entries: feed, unread: feed.map((e) => e.key).filter((k) => !read.has(k)) };
}

export interface NewsPostDetail {
  post: NewsPost;
  image: FileSummary | null;
  read: boolean;
  /** Important posts, for their author and publishers: who has read it. */
  readers: { userId: string; readAt: Date }[] | null;
  canEdit: boolean;
  canDecide: boolean;
}

export async function getNewsPost(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof postIdSchema>,
): Promise<NewsPostDetail> {
  authorize(ctx, READ);
  const { id } = postIdSchema.parse(input);
  const by = actingUser(ctx, READ);
  const row = await postOrNotFound(db, ctx, id);
  const publisher = can(ctx, PUBLISH);
  const author = row.authorId === by;
  const [files, read, readers] = await Promise.all([
    row.imageFileId
      ? describeFiles(db, ctx, { fileIds: [row.imageFileId] }, READ_IMAGES)
      : Promise.resolve([]),
    selectReadKeys(db, by, [postKey(row.id)]),
    row.kind === "important" && (author || publisher)
      ? selectReaders(db, postKey(row.id))
      : Promise.resolve(null),
  ]);
  const open = row.status === "draft" || row.status === "proposed";
  return {
    post: row,
    image: files[0] ?? null,
    read: read.size > 0,
    readers,
    canEdit:
      (author && open && can(ctx, PROPOSE)) ||
      (publisher &&
        row.status !== "draft" &&
        row.status !== "declined" &&
        row.status !== "archived"),
    canDecide: publisher && row.status === "proposed",
  };
}

/** One CRM version with its read mark and the requests its changes answer. */
export async function getRelease(
  db: DbExecutor,
  ctx: ActorContext,
  input: { name: string },
  deps: Deps = {},
): Promise<{
  release: Release;
  read: boolean;
  suggested: { id: string; number: number; title: string; authorId: string }[];
}> {
  authorize(ctx, READ);
  const name = z
    .string()
    .regex(/^[a-z0-9.]{1,20}$/)
    .parse(input.name);
  const by = actingUser(ctx, READ);
  // "next" was the one growing version before each update got its own (2026-12-20); old links open the newest.
  const release =
    name === "next"
      ? latestRelease(releasesOf(deps))
      : releasesOf(deps).find((r) => r.name === name);
  if (!release) throw new NotFound();
  const numbers = [...new Set(release.items.flatMap((i) => i.suggestions ?? []))];
  const [read, suggested] = await Promise.all([
    selectReadKeys(db, by, [releaseKey(release)]),
    numbers.length && can(ctx, "suggestions.submit")
      ? findSuggestionsByNumber(db, ctx, { numbers })
      : Promise.resolve([]),
  ]);
  return { release, read: read.size > 0, suggested };
}

/**
 * The newest version, while this person has not seen it yet ("What's new",
 * once per update). Someone who joined on or after the version's day gets
 * nothing: none of it is new to them (`since`: when their account was made).
 */
export async function whatsNew(
  db: DbExecutor,
  ctx: ActorContext,
  input: { since?: Date | null } = {},
  deps: Deps = {},
): Promise<Release | null> {
  authorize(ctx, READ);
  const by = actingUser(ctx, READ);
  const release = latestRelease(releasesOf(deps));
  if (!release) return null;
  if (input.since && input.since.getTime() >= new Date(`${release.date}T00:00:00Z`).getTime()) {
    return null;
  }
  const read = await selectReadKeys(db, by, [releaseKey(release)]);
  return read.size ? null : release;
}

/** Proposals for publishers, or the reader's own drafts, proposals and declined posts. */
export async function listNewsPosts(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listPostsSchema>,
): Promise<NewsPost[]> {
  authorize(ctx, PROPOSE);
  const data = listPostsSchema.parse(input);
  const by = actingUser(ctx, PROPOSE);
  if (data.side === "proposed") {
    authorize(ctx, PUBLISH);
    return selectPosts(db, { statuses: ["proposed"] }, data.limit);
  }
  return selectPosts(db, { statuses: ["draft", "proposed", "declined"], authorId: by }, data.limit);
}

export async function countNewsProposals(db: DbExecutor, ctx: ActorContext): Promise<number> {
  authorize(ctx, PUBLISH);
  return countPosts(db, "proposed");
}

/**
 * Writes a company news item: a new one, or an edit of one's own draft or
 * proposal, or a publisher's edit of a proposal or a published post. The
 * action decides the status: a draft, a proposal for the publishers, or
 * published (publishers only). Publishing an Important post tells everyone.
 */
export async function saveNewsPost(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof savePostSchema>,
  deps: Deps = {},
): Promise<{ id: string; status: PostStatus }> {
  authorize(ctx, PROPOSE);
  const data = savePostSchema.parse(input);
  const by = actingUser(ctx, PROPOSE);
  const publisher = can(ctx, PUBLISH);
  const at = clock(deps);
  const title = cleanText({ ro: data.titleRo, ru: data.titleRu, en: data.titleEn });
  const body = cleanText({ ro: data.bodyRo, ru: data.bodyRu, en: data.bodyEn });
  const pinnedUntil = data.kind === "important" ? (data.pinnedUntil ?? null) : null;
  const imageFileId = data.imageFileIds[0] ?? null;

  return inTransaction(db, async (tx) => {
    const before = data.id ? await postOrNotFound(tx, ctx, data.id, true) : null;
    if (before) {
      if (before.version !== data.version) throw new Conflict("stale");
      const ownOpen =
        before.authorId === by && (before.status === "draft" || before.status === "proposed");
      const publisherEdit =
        publisher && (before.status === "proposed" || before.status === "published");
      if (!ownOpen && !publisherEdit) throw new Forbidden(PUBLISH);
    }
    const next = nextStatus(
      (before?.status as PostStatus | undefined) ?? null,
      data.action,
      publisher,
    );
    if ("problem" in next) {
      if (next.problem === "publish_not_allowed") throw new Forbidden(PUBLISH);
      throw new Conflict(next.problem);
    }
    if (imageFileId && imageFileId !== before?.imageFileId) {
      await assertAttachable(tx, ctx, { fileIds: [imageFileId] }, NEWS_IMAGES);
    }
    const becomesPublished = next.status === "published" && before?.status !== "published";
    const fields = {
      kind: data.kind,
      title,
      body,
      imageFileId,
      pinnedUntil,
      status: next.status,
      declineReason: null,
      publishedBy: becomesPublished ? by : (before?.publishedBy ?? null),
      publishedAt: becomesPublished ? at : (before?.publishedAt ?? null),
      updatedBy: by,
      updatedAt: at,
    };
    const id = before?.id ?? newId(at);
    if (before) await updatePost(tx, id, fields);
    else await insertPost(tx, { id, authorId: by, createdAt: at, ...fields });
    await recordAudit(tx, ctx, {
      action: before ? "news.post.update" : "news.post.create",
      entityType: "news_post",
      entityId: id,
      before: before ? { status: before.status, kind: before.kind, title: before.title } : null,
      after: {
        status: next.status,
        kind: data.kind,
        title,
        pinnedUntil,
        image: Boolean(imageFileId),
      },
    });

    const notice = { postId: id, title: noticeTitle(title) };
    if (next.status === "proposed" && before?.status !== "proposed") {
      await emit(tx, ctx, {
        type: NEWS_NOTICE,
        aggregateType: "news_post",
        aggregateId: id,
        payload: { ...notice, by },
      });
    }
    if (becomesPublished && before && before.authorId !== by) {
      await notifyUsers(tx, ctx, {
        template: "news.post.decided",
        userIds: [before.authorId],
        data: { ...notice, outcome: "published" },
      });
    }
    if (becomesPublished && data.kind === "important") {
      const everyone = await listPermissionHolders(tx, ctx, { permission: READ });
      await notifyUsers(tx, ctx, {
        template: "news.important.published",
        userIds: everyone.filter((u) => u !== by),
        data: notice,
      });
    }
    return { id, status: next.status };
  });
}

/** A publisher declines a proposal with a reason; its author hears why. */
export async function declineNewsPost(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof declinePostSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, PUBLISH);
  const data = declinePostSchema.parse(input);
  const by = actingUser(ctx, PUBLISH);
  await inTransaction(db, async (tx) => {
    const row = await postOrNotFound(tx, ctx, data.id, true);
    if (row.version !== data.version) throw new Conflict("stale");
    if (row.status !== "proposed") throw new Conflict("post_closed");
    await updatePost(tx, row.id, {
      status: "declined",
      declineReason: data.reason,
      updatedBy: by,
      updatedAt: clock(deps),
    });
    await recordAudit(tx, ctx, {
      action: "news.post.decline",
      entityType: "news_post",
      entityId: row.id,
      before: { status: row.status },
      after: { status: "declined", reason: data.reason },
    });
    if (row.authorId !== by) {
      await notifyUsers(tx, ctx, {
        template: "news.post.decided",
        userIds: [row.authorId],
        data: { postId: row.id, title: noticeTitle(row.title), outcome: "declined" },
      });
    }
  });
}

/** Takes a post off the feed: its author's own draft or proposal, or any post for a publisher. */
export async function archiveNewsPost(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof archivePostSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, PROPOSE);
  const data = archivePostSchema.parse(input);
  const by = actingUser(ctx, PROPOSE);
  await inTransaction(db, async (tx) => {
    const row = await postOrNotFound(tx, ctx, data.id, true);
    if (row.version !== data.version) throw new Conflict("stale");
    if (row.status === "archived") throw new Conflict("post_closed");
    const own = row.authorId === by && (row.status === "draft" || row.status === "proposed");
    if (!own && !can(ctx, PUBLISH)) throw new Forbidden(PUBLISH);
    await updatePost(tx, row.id, {
      status: "archived",
      declineReason: null,
      updatedBy: by,
      updatedAt: clock(deps),
    });
    await recordAudit(tx, ctx, {
      action: "news.post.archive",
      entityType: "news_post",
      entityId: row.id,
      before: { status: row.status },
      after: { status: "archived" },
    });
  });
}

/**
 * Marks items as read by this person ("Got it", "I have read it", "Mark
 * all as read"). Keys of posts must name published posts. Reading an
 * Important post is audited: it is an acknowledgement.
 */
export async function markNewsRead(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof markReadSchema>,
  deps: Deps = {},
): Promise<{ marked: number }> {
  authorize(ctx, READ);
  const { keys } = markReadSchema.parse(input);
  const by = actingUser(ctx, READ);
  return inTransaction(db, async (tx) => {
    const versions = new Set(releasesOf(deps).map(releaseKey));
    // A version key that no longer matches (a tab left open across a deploy) is skipped, not refused.
    const unique = [...new Set(keys)].filter((k) => !k.startsWith("version:") || versions.has(k));
    const posts = await Promise.all(
      unique.filter((k) => k.startsWith("post:")).map((k) => selectPost(tx, k.slice(5))),
    );
    if (posts.some((p) => !p || p.status !== "published")) throw new NotFound();
    if (unique.length === 0) return { marked: 0 };
    const fresh = new Set(await insertReads(tx, by, unique, clock(deps)));
    for (const p of posts) {
      if (p && p.kind === "important" && fresh.has(postKey(p.id))) {
        await recordAudit(tx, ctx, {
          action: "news.post.read",
          entityType: "news_post",
          entityId: p.id,
          before: null,
          after: { read: true },
        });
      }
    }
    return { marked: fresh.size };
  });
}

/**
 * Worker side of `news.post.proposed.v1` (`news.notify-publishers`): tells
 * every publisher, except the one who caused it, once per event.
 */
export async function notifyNewsPublishers(
  db: Db,
  ctx: ActorContext,
  job: { eventId: string; payload: unknown },
): Promise<"notified" | "duplicate"> {
  authorize(ctx, PUBLISH);
  const data = noticePayload.parse(job.payload);
  return inTransaction(db, async (tx) => {
    if (!(await markProcessed(tx, NEWS_NOTICE_SUBSCRIBER, job.eventId))) return "duplicate";
    const holders = await listPermissionHolders(tx, ctx, { permission: PUBLISH });
    await notifyUsers(tx, ctx, {
      template: "news.post.proposed",
      userIds: holders.filter((id) => id !== data.by),
      data: { postId: data.postId, title: data.title },
    });
    return "notified";
  });
}
