import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listMyNotifications } from "@/modules/notifications";
import { AllNotificationsScreen } from "@/modules/notifications/ui/all-screen";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { PageHeader } from "@/ui";

export const dynamic = "force-dynamic";

/**
 * All Notifications (Max 2026-12-19), linked from the bell, which lists unread
 * ones only. Any signed-in user, their own notices only; `?before=` pages.
 */
export default async function NotificationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ before?: string | string[] }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user") notFound();
  const { before } = await searchParams;
  const cursor = typeof before === "string" ? before : undefined;
  const [page, t] = await Promise.all([
    listMyNotifications(getDb(), actor, { limit: 50, ...(cursor ? { before: cursor } : {}) }),
    getTranslations({ locale, namespace: "notifications.all" }),
  ]);
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <AllNotificationsScreen
        items={page.items}
        unread={page.unread}
        nextCursor={page.nextCursor}
        isFirstPage={!cursor}
      />
    </>
  );
}
