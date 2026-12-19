import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";
import { currentActor } from "@/modules/identity";
import { listTelegramGroups } from "@/modules/telegram";
import { TelegramGroupsScreen } from "@/modules/telegram/ui/groups-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { approveTelegramGroupAction, blockTelegramGroupAction } from "./actions";
import { AdminTabs, firstAllowedSibling } from "../_lib/admin-tabs";

export const dynamic = "force-dynamic";

/** Admin: Telegram Groups (telegram.chats.manage, ADR-063). Without it the page does not exist. */
export default async function TelegramGroupsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor) notFound();
  if (!can(actor, "telegram.chats.manage")) {
    // The menu's "Telegram" link lands here; send those without this page to its sibling.
    const sibling = firstAllowedSibling(actor, "telegram");
    if (!sibling) notFound();
    return redirect({ href: sibling, locale });
  }
  const groups = await listTelegramGroups(getDb(), actor);
  return (
    <>
      <AdminTabs actor={actor} locale={locale} set="telegram" />
      <TelegramGroupsScreen
        groups={groups}
        approve={approveTelegramGroupAction}
        block={blockTelegramGroupAction}
      />
    </>
  );
}
