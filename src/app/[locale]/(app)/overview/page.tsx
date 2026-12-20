import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { listExpenseCategories } from "@/modules/bank";
import { currentActor } from "@/modules/identity";
import { getOverview, getRefreshStatus } from "@/modules/reporting";
import { OverviewScreen } from "@/modules/reporting/ui/overview-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { categoryName } from "../bank/transactions/_names";
import { newsCard } from "../news/_lib";
import { NewsCard } from "@/modules/news/ui/news-list";
import { requestRefreshAction } from "./actions";

export const dynamic = "force-dynamic";

/** The management overview (reporting.overview.read; each card its own source permission). */
export default async function OverviewPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "reporting.overview.read")) notFound();
  const db = getDb();
  const [overview, status, categories, news] = await Promise.all([
    getOverview(db, actor),
    getRefreshStatus(db, actor),
    can(actor, "bank.read") ? listExpenseCategories(db, actor) : Promise.resolve([]),
    newsCard(db, actor, locale),
  ]);
  return (
    <OverviewScreen
      overview={overview}
      asOf={status.asOf?.toISOString() ?? null}
      lastFailedAt={status.lastFailedAt?.toISOString() ?? null}
      now={new Date().toISOString()}
      categoryNames={Object.fromEntries(categories.map((c) => [c.code, categoryName(c, locale)]))}
      canRefresh={can(actor, "reporting.refresh")}
      refresh={requestRefreshAction}
      news={news ? <NewsCard items={news.items} unread={news.unread} /> : null}
    />
  );
}
