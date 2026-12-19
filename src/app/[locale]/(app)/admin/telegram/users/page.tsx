import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listTelegramUsers } from "@/modules/telegram";
import { TelegramUsersScreen } from "@/modules/telegram/ui/users-screen";
import { can, ROLE_CODES } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { unlinkTelegramUserAction } from "../actions";
import { AdminTabs } from "../../_lib/admin-tabs";

export const dynamic = "force-dynamic";

/** Admin: Telegram Users (F12, telegram.users.read); unlink needs telegram.chats.manage. */
export default async function TelegramUsersPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "telegram.users.read")) notFound();
  const [users, t] = await Promise.all([
    listTelegramUsers(getDb(), actor),
    getTranslations({ locale, namespace: "roles" }),
  ]);
  const roleLabels = Object.fromEntries(ROLE_CODES.map((code) => [code, t(code)]));
  return (
    <>
      <AdminTabs actor={actor} locale={locale} set="telegram" />
      <TelegramUsersScreen
        users={users}
        roleLabels={roleLabels}
        {...(can(actor, "telegram.chats.manage") ? { unlink: unlinkTelegramUserAction } : {})}
      />
    </>
  );
}
