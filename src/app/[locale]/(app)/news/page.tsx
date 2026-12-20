import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { countNewsProposals, listNews, listNewsPosts } from "@/modules/news";
import { NewsScreen } from "@/modules/news/ui/news-screen";
import { NEWS_SIDES, type NewsSide } from "@/modules/news/ui/views";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { createNewsPostAction, markNewsReadAction } from "./actions";
import { feedItems, postItems } from "./_lib";

export const dynamic = "force-dynamic";

/** Overview > News (ADR-100 part B): CRM versions and company news. */
export default async function NewsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ side?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "news.read")) notFound();
  const db = getDb();
  const canPublish = can(actor, "news.publish");
  const canPropose = can(actor, "news.propose");
  const sides = NEWS_SIDES.filter(
    (s) => (s !== "proposed" || canPublish) && (s !== "mine" || canPropose),
  );
  const asked = (await searchParams).side as NewsSide | undefined;
  const side: NewsSide = asked && sides.includes(asked) ? asked : "all";

  const [items, proposals] = await Promise.all([
    side === "proposed" || side === "mine"
      ? listNewsPosts(db, actor, { side }).then((posts) => postItems(posts, locale))
      : listNews(db, actor, { type: side }).then((f) => feedItems(f.entries, f.unread, locale)),
    canPublish ? countNewsProposals(db, actor) : Promise.resolve(undefined),
  ]);
  return (
    <NewsScreen
      side={side}
      sides={sides}
      items={items}
      counts={{ proposed: proposals }}
      canPublish={canPublish}
      canPropose={canPropose}
      actions={{ save: createNewsPostAction, markRead: markNewsReadAction }}
    />
  );
}
