import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import { getRelease } from "@/modules/news";
import { ReleaseScreen } from "@/modules/news/ui/release-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { NotFound } from "@/platform/problem";

import { markNewsReadAction } from "../../actions";
import { releaseView } from "../../_lib";

export const dynamic = "force-dynamic";

/** One CRM version as a news item, with all its changes (ADR-100 part B). */
export default async function ReleasePage({
  params,
}: {
  params: Promise<{ locale: string; name: string }>;
}) {
  const { locale, name } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "news.read") || !/^[a-z0-9.]{1,20}$/.test(name)) notFound();
  const db = getDb();
  const detail = await getRelease(db, actor, { name }).catch((e: unknown) => {
    if (e instanceof NotFound) notFound();
    throw e;
  });
  const [staff, t] = await Promise.all([
    detail.suggested.length
      ? listStaff(db, actor, { permission: "news.read" })
      : Promise.resolve([]),
    getTranslations({ locale, namespace: "news" }),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const view = await releaseView(
    actor,
    detail.release,
    detail.read,
    detail.suggested,
    (id) => names.get(id) ?? t("formerColleague"),
    locale,
  );
  return <ReleaseScreen release={view} markRead={markNewsReadAction} />;
}
