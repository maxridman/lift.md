/**
 * News (ADR-100 part B), pure rules: the kinds of company news, the post
 * statuses, read keys, text in the reader's language and how the feed
 * merges CRM version notes (code files) with company posts. No I/O.
 */
export const NEWS_LOCALES = ["ro", "ru", "en"] as const;
export type NewsLocale = (typeof NEWS_LOCALES)[number];
export type LocalText = Partial<Record<NewsLocale, string>>;

/** Company news written in the CRM; CRM version notes are code (`releases/`). */
export const POST_KINDS = ["event", "important"] as const;
export type PostKind = (typeof POST_KINDS)[number];

export const POST_STATUSES = ["draft", "proposed", "published", "declined", "archived"] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

/** What a form asks for: keep a draft, send for approval, or publish. */
export const POST_ACTIONS = ["draft", "propose", "publish"] as const;
export type PostAction = (typeof POST_ACTIONS)[number];

export const MAX_TITLE = 200;
export const MAX_BODY = 8000;
export const MAX_REASON = 500;
/** Items on the Overview, Home and phone cards. */
export const CARD_ITEMS = 5;

/** The text in the reader's language, else Romanian, else any written one. */
export function localText(text: LocalText, locale: NewsLocale): string {
  return (
    text[locale]?.trim() ||
    text.ro?.trim() ||
    NEWS_LOCALES.map((l) => text[l]?.trim()).find(Boolean) ||
    ""
  );
}

/** Only the languages actually written, trimmed. */
export function cleanText(text: LocalText): LocalText {
  const out: LocalText = {};
  for (const l of NEWS_LOCALES) {
    const v = text[l]?.trim();
    if (v) out[l] = v;
  }
  return out;
}

export const hasText = (text: LocalText) => NEWS_LOCALES.some((l) => Boolean(text[l]?.trim()));

/** A CRM version: one news item with all its changes (Max 2026-12-20). */
export interface Release {
  /** "next" while in testing on crm.lift.md; the production release date ("2026.12.27") once released. */
  name: string;
  /** The day the version reached crm.lift.md (YYYY-MM-DD), for the feed's order. */
  date: string;
  items: readonly ReleaseItem[];
}

export interface ReleaseItem {
  /** Stable within its release, for the "What's new" key. */
  id: string;
  /** The left-menu section the change belongs to (help sections). */
  section: string;
  text: Record<NewsLocale, string>;
  /** A help article id: "How to use". */
  help?: string;
  /** Improvement request numbers this change answers: "suggested by". */
  suggestions?: readonly number[];
}

/**
 * The read key of a version. It names the number of changes too, so a
 * version still in testing shows its "What's new" again when changes are
 * added (once per person per update).
 */
export const releaseKey = (r: Release) => `version:${r.name}#${r.items.length}`;
export const postKey = (id: string) => `post:${id}`;
export const READ_KEY =
  /^(post:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|version:[a-z0-9.]{1,20}#\d{1,4})$/;

/** Newest first: by date, then by name with numbers compared as numbers (update 10 after 9). */
const newestRelease = (a: Release, b: Release) =>
  b.date.localeCompare(a.date) || b.name.localeCompare(a.name, "en", { numeric: true });

/** The newest version first (by date, then name). */
export function latestRelease(releases: readonly Release[]): Release | null {
  return [...releases].sort(newestRelease)[0] ?? null;
}

export interface FeedPost {
  id: string;
  kind: string;
  publishedAt: Date;
  pinnedUntil: string | null;
}

export type FeedEntry<P extends FeedPost> =
  | { type: "release"; key: string; at: Date; release: Release }
  | { type: "post"; key: string; at: Date; post: P; pinned: boolean };

/**
 * One feed: version notes and published posts, newest first; Important
 * posts pinned until their date (inclusive, `today` as YYYY-MM-DD) stay on top.
 */
export function mergeFeed<P extends FeedPost>(
  releases: readonly Release[],
  posts: readonly P[],
  today: string,
): FeedEntry<P>[] {
  const entries: FeedEntry<P>[] = [
    ...releases.map((release) => ({
      type: "release" as const,
      key: releaseKey(release),
      at: new Date(`${release.date}T00:00:00Z`),
      release,
    })),
    ...posts.map((post) => ({
      type: "post" as const,
      key: postKey(post.id),
      at: post.publishedAt,
      post,
      pinned: post.kind === "important" && post.pinnedUntil !== null && post.pinnedUntil >= today,
    })),
  ];
  const pinned = (e: FeedEntry<P>) => (e.type === "post" && e.pinned ? 1 : 0);
  const sameDay = (a: FeedEntry<P>, b: FeedEntry<P>) =>
    a.type === "release" && b.type === "release" ? newestRelease(a.release, b.release) : 0;
  return entries.sort(
    (a, b) => pinned(b) - pinned(a) || b.at.getTime() - a.at.getTime() || sameDay(a, b),
  );
}

/** What a save does to a post's status, or why it may not (null status: refused). */
export function nextStatus(
  current: PostStatus | null,
  action: PostAction,
  canPublish: boolean,
): { status: PostStatus } | { problem: "publish_not_allowed" | "post_closed" } {
  if (current === "published" || current === "declined" || current === "archived") {
    // A published post may be corrected by a publisher; it stays published.
    if (current === "published" && canPublish && action === "publish")
      return { status: "published" };
    return { problem: "post_closed" };
  }
  if (action === "publish")
    return canPublish ? { status: "published" } : { problem: "publish_not_allowed" };
  if (action === "propose") return { status: "proposed" };
  // A proposal stays with the publishers until they decide: saving it never takes it back
  // to a draft (no repeated "waiting for approval" notices, no proposal hidden from them).
  if (current === "proposed") return { status: "proposed" };
  return { status: "draft" };
}
