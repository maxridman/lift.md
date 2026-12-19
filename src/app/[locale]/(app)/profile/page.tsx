import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor, getMyCodeSettings } from "@/modules/identity";
import { CodeSettingsCard } from "@/modules/identity/ui/code-settings-card";
import { getMyNoticeSettings } from "@/modules/notifications";
import { NoticeSettingsCard } from "@/modules/notifications/ui/settings-card";
import { getMyTelegramLink } from "@/modules/telegram";
import { TelegramLinkCard } from "@/modules/telegram/ui/link-card";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { PageHeader } from "@/ui";

import { createLinkCodeAction, unlinkMyTelegramAction } from "../admin/telegram/actions";
import {
  confirmPhoneCheckAction,
  saveNoticeSettingsAction,
  sendPhoneCheckAction,
  switchToEmailCodesAction,
} from "./actions";

export const dynamic = "force-dynamic";

/**
 * My profile (identity.self.manage): sign-in codes (ADR-069), notification
 * settings (ADR-097) and the Telegram link (M5, ADR-063).
 */
export default async function ProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user") notFound();
  const [codes, link, notices, t] = await Promise.all([
    getMyCodeSettings(getDb(), actor),
    getMyTelegramLink(getDb(), actor),
    getMyNoticeSettings(getDb(), actor),
    getTranslations({ locale, namespace: "shell.user" }),
  ]);
  return (
    <>
      <PageHeader title={t("profile")} />
      <div className="flex flex-col gap-section">
        {codes.required ? (
          <CodeSettingsCard
            settings={codes}
            sendCheck={sendPhoneCheckAction}
            confirmCheck={confirmPhoneCheckAction}
            switchToEmail={switchToEmailCodesAction}
          />
        ) : null}
        <NoticeSettingsCard
          settings={notices}
          telegramLinked={link !== null}
          save={saveNoticeSettingsAction}
        />
        <TelegramLinkCard
          link={link}
          createCode={createLinkCodeAction}
          unlink={unlinkMyTelegramAction}
        />
      </div>
    </>
  );
}
