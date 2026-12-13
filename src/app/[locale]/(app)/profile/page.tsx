import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { getMyTelegramLink } from "@/modules/telegram";
import { TelegramLinkCard } from "@/modules/telegram/ui/link-card";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { PageHeader } from "@/ui";

import { createLinkCodeAction, unlinkMyTelegramAction } from "../admin/telegram/actions";

export const dynamic = "force-dynamic";

/** My profile (identity.self.manage): for now, the Telegram link (M5, ADR-063). */
export default async function ProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user") notFound();
  const [link, t] = await Promise.all([
    getMyTelegramLink(getDb(), actor),
    getTranslations({ locale, namespace: "shell.user" }),
  ]);
  return (
    <>
      <PageHeader title={t("profile")} />
      <TelegramLinkCard
        link={link}
        createCode={createLinkCodeAction}
        unlink={unlinkMyTelegramAction}
      />
    </>
  );
}
