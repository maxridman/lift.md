import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { getAssistantUse } from "@/modules/assistant";
import { AssistantSettingsScreen } from "@/modules/assistant/ui/assistant-settings-screen";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { saveAssistantBudgetAction } from "./actions";

export const dynamic = "force-dynamic";

/** Settings, AI Assistant: this month's cost and the budget (assistant.manage, ADR-105). */
export default async function AssistantSettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "assistant.manage")) notFound();
  const use = await getAssistantUse(getDb(), actor);
  return <AssistantSettingsScreen use={use} save={saveAssistantBudgetAction} />;
}
