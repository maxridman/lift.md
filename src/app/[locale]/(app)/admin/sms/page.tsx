import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { getSmsSettings } from "@/modules/notifications";
import { SmsSettingsScreen } from "@/modules/notifications/ui/sms-settings-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { saveSmsSettingsAction } from "./actions";

export const dynamic = "force-dynamic";

/** Admin, SMS: the sms.md account for sign-in codes (admin.integrations.manage, ADR-069). */
export default async function SmsSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "admin.integrations.manage")) notFound();
  const settings = await getSmsSettings(getDb(), actor);
  return <SmsSettingsScreen settings={settings} save={saveSmsSettingsAction} />;
}
