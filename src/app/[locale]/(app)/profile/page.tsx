import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { pushPublicKey } from "@/composition";
import { currentActor, getMyCodeSettings, getOwnImage } from "@/modules/identity";
import { CodeSettingsCard } from "@/modules/identity/ui/code-settings-card";
import { UserPhotoEditor } from "@/modules/identity/ui/user-photo-editor";
import { getMyNoticeSettings, listMyPushDevices } from "@/modules/notifications";
import { PushDevices } from "@/modules/notifications/ui/push-devices";
import { NoticeSettingsCard } from "@/modules/notifications/ui/settings-card";
import { getMyFormat } from "@/modules/secretary";
import { MyFormatCard } from "@/modules/secretary/ui/my-format-card";
import { getMyCalendarLink } from "@/modules/tasks";
import { CalendarLinkCard } from "@/modules/tasks/ui/calendar-link-card";
import { getMyTelegramLink } from "@/modules/telegram";
import { TelegramLinkCard } from "@/modules/telegram/ui/link-card";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";
import { newId } from "@/platform/ids";
import { Card, PageHeader } from "@/ui";

import { createLinkCodeAction, unlinkMyTelegramAction } from "../admin/telegram/actions";
import {
  confirmPhoneCheckAction,
  createCalendarLinkAction,
  saveMyFormatAction,
  saveNoticeSettingsAction,
  sendPhoneCheckAction,
  stopCalendarLinkAction,
  switchToEmailCodesAction,
} from "./actions";

export const dynamic = "force-dynamic";

/**
 * My profile (identity.self.manage): photo (ADR-120), sign-in codes (ADR-069), notification
 * settings (ADR-097) with push devices (ADR-119), the Telegram link (M5, ADR-063), the private
 * calendar link (ADR-099) and how the voice secretary speaks with them (ADR-123).
 */
export default async function ProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user") notFound();
  const calendar = can(actor, "tasks.work");
  const calls = can(actor, "secretary.call");
  const pushKey = pushPublicKey();
  const [image, codes, link, notices, feed, devices, format, t, tp] = await Promise.all([
    getOwnImage(getDb(), actor),
    getMyCodeSettings(getDb(), actor),
    getMyTelegramLink(getDb(), actor),
    getMyNoticeSettings(getDb(), actor),
    calendar ? getMyCalendarLink(getDb(), actor) : null,
    pushKey ? listMyPushDevices(getDb(), actor) : [],
    calls ? getMyFormat(getDb(), actor) : null,
    getTranslations({ locale, namespace: "shell.user" }),
    getTranslations({ locale, namespace: "userPhoto" }),
  ]);
  return (
    <>
      <PageHeader title={t("profile")} />
      <div className="flex flex-col gap-section">
        <Card title={tp("title")}>
          <UserPhotoEditor
            userId={actor.userId}
            name={actor.name ?? actor.email ?? ""}
            image={image}
            canChange
          />
        </Card>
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
          devices={pushKey ? <PushDevices devices={devices} publicKey={pushKey} /> : undefined}
          save={saveNoticeSettingsAction}
        />
        <TelegramLinkCard
          link={link}
          createCode={createLinkCodeAction}
          unlink={unlinkMyTelegramAction}
        />
        {feed ? (
          <CalendarLinkCard
            link={{
              active: feed.active,
              createdAt: feed.createdAt?.toISOString() ?? null,
              lastReadAt: feed.lastReadAt?.toISOString() ?? null,
            }}
            appUrl={serverEnv().APP_URL ?? ""}
            create={createCalendarLinkAction}
            stop={stopCalendarLinkAction}
          />
        ) : null}
        {calls ? <MyFormatCard format={format} save={saveMyFormatAction} /> : null}
      </div>
    </>
  );
}
