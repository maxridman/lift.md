import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { listReceivableTypes } from "@/modules/billing";
import { ReceivableTypesScreen } from "@/modules/billing/ui/receivable-types-screen";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { createReceivableTypeAction, updateReceivableTypeAction } from "../../actions";

export const dynamic = "force-dynamic";

/**
 * Billing settings: receivable types (CRM revision 1, remarks 9 and 10).
 * Readable with billing.read; the Admin, who has no billing.read, reaches it
 * through billing.receivable_type.manage.
 */
export default async function ReceivableTypesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  const canManage = actor !== null && can(actor, "billing.receivable_type.manage");
  if (!actor || !(canManage || can(actor, "billing.read"))) notFound();
  const types = await listReceivableTypes(getDb(), actor);
  return (
    <ReceivableTypesScreen
      types={types}
      canManage={canManage}
      create={createReceivableTypeAction}
      update={updateReceivableTypeAction}
    />
  );
}
