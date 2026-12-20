import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import { getNewsPost, localText, type NewsLocale } from "@/modules/news";
import { NewsPostScreen } from "@/modules/news/ui/news-post-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { NotFound } from "@/platform/problem";
import { getTranslations } from "next-intl/server";

import {
  archiveNewsPostAction,
  declineNewsPostAction,
  markNewsReadAction,
  saveNewsPostAction,
} from "../actions";

export const dynamic = "force-dynamic";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One company news item (ADR-100 part B). */
export default async function NewsPostPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "news.read") || !ID.test(id)) notFound();
  const db = getDb();
  const detail = await getNewsPost(db, actor, { id }).catch((e: unknown) => {
    if (e instanceof NotFound) notFound();
    throw e;
  });
  const [staff, t] = await Promise.all([
    listStaff(db, actor, { permission: "news.read" }),
    getTranslations({ locale, namespace: "news" }),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const name = (userId: string) => names.get(userId) ?? t("formerColleague");
  const p = detail.post;
  const l = (locale === "ru" || locale === "en" ? locale : "ro") as NewsLocale;
  const me = actor.kind === "user" ? actor.userId : null;
  const readSet = new Set(detail.readers?.map((r) => r.userId) ?? []);
  const own = p.authorId === me && (p.status === "draft" || p.status === "proposed");
  return (
    <NewsPostScreen
      post={{
        id: p.id,
        version: p.version,
        kind: p.kind as "event" | "important",
        status: p.status as "draft" | "proposed" | "published" | "declined" | "archived",
        title: localText(p.title, l),
        body: localText(p.body, l),
        declineReason: p.declineReason,
        pinnedUntil: p.pinnedUntil,
        author: name(p.authorId),
        publishedAt: p.publishedAt?.toISOString() ?? null,
        image: detail.image,
        read: detail.read,
        readers: detail.readers
          ? {
              read: detail.readers.map((r) => ({
                name: name(r.userId),
                at: r.readAt.toISOString(),
              })),
              notRead: staff
                .filter((s) => !readSet.has(s.id) && s.id !== p.authorId)
                .map((s) => s.name),
            }
          : null,
        form: {
          id: p.id,
          version: p.version,
          kind: p.kind as "event" | "important",
          title: p.title,
          body: p.body,
          imageFileIds: p.imageFileId ? [p.imageFileId] : [],
          pinnedUntil: p.pinnedUntil,
        },
      }}
      canEdit={detail.canEdit}
      canDecide={detail.canDecide}
      canArchive={p.status !== "archived" && (own || can(actor, "news.publish"))}
      canPublish={can(actor, "news.publish")}
      actions={{
        save: saveNewsPostAction,
        decline: declineNewsPostAction,
        archive: archiveNewsPostAction,
        markRead: markNewsReadAction,
      }}
    />
  );
}
