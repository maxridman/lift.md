import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listTelegramGroups } from "@/modules/telegram";
import { TelegramGroupsScreen } from "@/modules/telegram/ui/groups-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { approveTelegramGroupAction, blockTelegramGroupAction } from "./actions";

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
  if (!actor || !can(actor, "telegram.chats.manage")) notFound();
  const groups = await listTelegramGroups(getDb(), actor);
  return (
    <TelegramGroupsScreen
      groups={groups}
      approve={approveTelegramGroupAction}
      block={blockTelegramGroupAction}
    />
  );
}
