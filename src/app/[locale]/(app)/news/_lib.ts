import { listHelpArticles } from "@/modules/help";
import {
  CARD_ITEMS,
  listNews,
  localText,
  type NewsEntry,
  type NewsLocale,
  type NewsPost,
  postKey,
  type Release,
  releaseKey,
} from "@/modules/news";
import type { NewsItemView, ReleaseView } from "@/modules/news/ui/views";
import { can, type ActorContext } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

/** News views in the reader's language (ADR-100 part B). */

const SUMMARY = 220;
const localeOf = (l: string): NewsLocale => (l === "ru" || l === "en" ? l : "ro");
const short = (text: string) => (text.length > SUMMARY ? `${text.slice(0, SUMMARY - 1)}…` : text);

function releaseSummary(r: Release, locale: NewsLocale): string {
  return short(r.items.map((i) => i.text[locale]).join(" · "));
}

export function feedItems(
  entries: NewsEntry[],
  unread: readonly string[],
  locale: string,
): NewsItemView[] {
  const l = localeOf(locale);
  const fresh = new Set(unread);
  return entries.map((e) =>
    e.type === "release"
      ? {
          key: e.key,
          type: "release",
          href: `/news/version/${e.release.name}`,
          title: null,
          release: e.release.name,
          summary: releaseSummary(e.release, l),
          changes: e.release.items.length,
          at: e.at.toISOString(),
          pinned: false,
          unread: fresh.has(e.key),
          status: null,
        }
      : {
          key: e.key,
          type: e.post.kind as "event" | "important",
          href: `/news/${e.post.id}`,
          title: localText(e.post.title, l),
          release: null,
          summary: short(localText(e.post.body, l)),
          changes: 0,
          at: e.at.toISOString(),
          pinned: e.pinned,
          unread: fresh.has(e.key),
          status: null,
        },
  );
}

/** Drafts, proposals and declined posts: not in the feed, shown with their status. */
export function postItems(posts: NewsPost[], locale: string): NewsItemView[] {
  const l = localeOf(locale);
  return posts.map((p) => ({
    key: postKey(p.id),
    type: p.kind as "event" | "important",
    href: `/news/${p.id}`,
    title: localText(p.title, l),
    release: null,
    summary: short(localText(p.body, l)),
    changes: 0,
    at: (p.publishedAt ?? p.updatedAt).toISOString(),
    pinned: false,
    unread: false,
    status: p.status as NewsItemView["status"],
  }));
}

/** The latest items for the Overview, Home and phone cards; null without news.read. */
export async function newsCard(db: Db, ctx: ActorContext, locale: string) {
  if (!can(ctx, "news.read")) return null;
  const feed = await listNews(db, ctx, { limit: 50 });
  const items = feedItems(feed.entries, feed.unread, locale);
  return { items: items.slice(0, CARD_ITEMS), unread: feed.unread.length };
}

export async function releaseView(
  ctx: ActorContext,
  release: Release,
  read: boolean,
  suggested: { id: string; number: number; title: string; authorId: string }[],
  name: (id: string) => string,
  locale: string,
): Promise<ReleaseView> {
  const l = localeOf(locale);
  const articles = can(ctx, "help.read") ? await listHelpArticles(ctx, { locale }) : [];
  const help = new Map(articles.map((a) => [a.id, a]));
  const byNumber = new Map(suggested.map((s) => [s.number, s]));
  const sections: ReleaseView["sections"] = [];
  for (const item of release.items) {
    let group = sections.find((s) => s.section === item.section);
    if (!group) {
      group = { section: item.section, items: [] };
      sections.push(group);
    }
    const article = item.help ? help.get(item.help) : undefined;
    group.items.push({
      id: item.id,
      text: item.text[l],
      help: article ? { id: article.id, title: article.title } : null,
      suggestedBy: (item.suggestions ?? []).flatMap((n) => {
        const s = byNumber.get(n);
        return s ? [{ id: s.id, number: s.number, title: s.title, author: name(s.authorId) }] : [];
      }),
    });
  }
  return { name: release.name, date: release.date, key: releaseKey(release), read, sections };
}
