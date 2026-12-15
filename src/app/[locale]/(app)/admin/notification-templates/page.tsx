import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listClientTemplates } from "@/modules/notifications";
import { ClientTemplatesScreen } from "@/modules/notifications/ui/client-templates-screen";
import { STAGES } from "@/modules/projects";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { createClientTemplateAction, updateClientTemplateAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Administration > Settings > Notification Templates (CRM revision 2 PR H2, ADR-086):
 * SMS and email templates for debtor reminders, payment and stage notices.
 * Editors hold notifications.template.manage; senders may read them.
 */
export default async function ClientTemplatesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  const canManage = actor !== null && can(actor, "notifications.template.manage");
  if (!actor || !(canManage || can(actor, "notifications.client.send"))) notFound();
  const [templates, tp] = await Promise.all([
    listClientTemplates(getDb(), actor),
    getTranslations("projects.stages"),
  ]);
  return (
    <ClientTemplatesScreen
      templates={templates}
      stages={STAGES.map((s) => ({ value: s, label: tp(s) }))}
      canManage={canManage}
      create={createClientTemplateAction}
      update={updateClientTemplateAction}
    />
  );
}
