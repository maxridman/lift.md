import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { listSentActEdits } from "@/modules/billing";
import { ActApprovalsScreen } from "@/modules/billing/ui/act-approvals-screen";
import { currentActor, userNames } from "@/modules/identity";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { clientNames, contractLabels } from "../../billing/_lib";
import { approveActEditsAction, previewSentActEditsAction, returnActEditsAction } from "./actions";

export const dynamic = "force-dynamic";

/** Servicing > Act Edits: what accounting changed on the acts, to approve (billing.act_edit.approve). */
export default async function ActApprovalsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "billing.act_edit.approve")) notFound();
  const { items, truncated } = await listSentActEdits(getDb(), actor);
  const [names, labels, people] = await Promise.all([
    clientNames(
      actor,
      items.map((i) => i.clientId),
    ),
    contractLabels(
      actor,
      items.map((i) => i.contractId),
    ),
    userNames(getDb(), actor, [...new Set(items.map((i) => i.sentBy))]),
  ]);
  return (
    <ActApprovalsScreen
      items={items}
      truncated={truncated}
      clients={Object.fromEntries(names.map((n) => [n.id, n.name]))}
      contracts={Object.fromEntries(Object.entries(labels).map(([id, l]) => [id, l.number]))}
      people={Object.fromEntries(people)}
      actions={{
        preview: previewSentActEditsAction,
        approve: approveActEditsAction,
        giveBack: returnActEditsAction,
      }}
    />
  );
}
