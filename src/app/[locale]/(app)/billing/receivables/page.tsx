import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import {
  listDeferrals,
  listOpenItems,
  listReceivables,
  listReceivableTypes,
} from "@/modules/billing";
import { ReceivablesScreen } from "@/modules/billing/ui/payments-screens";
import { currentActor } from "@/modules/identity";
import { listClientTable } from "@/modules/register";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { clientNames } from "../_lib";
import {
  addReceivableAction,
  decideDeferralAction,
  requestDeferralAction,
  voidReceivableAction,
} from "../actions";

export const dynamic = "force-dynamic";

/**
 * Billing: who owes what, per client (billing.read, or for servicing
 * billing.receivables.read: totals only, no statement pages). With
 * billing.read also every open item, by type and issue date, and (with
 * billing.payment.write) Add receivable (CRM revision 1, remark 9), and
 * due date deferrals: request (billing.deferral.write) and decide
 * (billing.deferral.approve) (CRM revision 2 PR H, ADR-085).
 */
export default async function ReceivablesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !(can(actor, "billing.read") || can(actor, "billing.receivables.read"))) {
    notFound();
  }
  const db = getDb();
  const { today, rows } = await listReceivables(db, actor);
  const openItems = can(actor, "billing.read")
    ? await openItemsProps(actor, locale, today, rows)
    : null;
  // A client with only receivables added by hand has no statement to name it.
  const named = openItems
    ? rows.map((r) => ({ ...r, clientName: r.clientName ?? openItems.clients[r.clientId] ?? null }))
    : rows;
  return (
    <ReceivablesScreen
      rows={named}
      today={today}
      canOpenAccounts={can(actor, "billing.read")}
      exportHref={
        can(actor, "billing.export") ? `/api/v1/billing/receivables.xlsx?locale=${locale}` : null
      }
      openItems={openItems ?? undefined}
      deferrals={
        openItems
          ? {
              deferrals: openItems.deferrals,
              clients: openItems.clients,
              canApprove: can(actor, "billing.deferral.approve"),
              decide: decideDeferralAction,
            }
          : undefined
      }
    />
  );
}

async function openItemsProps(
  actor: ActorContext,
  locale: string,
  today: string,
  rows: readonly { clientId: string }[],
) {
  const db = getDb();
  const canWrite = can(actor, "billing.payment.write");
  const [{ items, truncated }, types, deferrals] = await Promise.all([
    listOpenItems(db, actor),
    listReceivableTypes(db, actor),
    listDeferrals(db, actor),
  ]);
  const pickable =
    canWrite && can(actor, "register.read")
      ? (await listClientTable(db, actor, {})).rows.map((c) => ({
          id: c.id,
          name: c.shortName ?? c.legalName,
          idno: c.idno,
        }))
      : [];
  const named = await clientNames(actor, [
    ...items.map((i) => i.clientId),
    ...rows.map((r) => r.clientId),
    ...deferrals.map((d) => d.clientId),
  ]);
  return {
    items,
    truncated,
    types,
    clients: Object.fromEntries(named.map((c) => [c.id, c.name])),
    pickable: pickable.toSorted((a, b) => a.name.localeCompare(b.name, locale)),
    today,
    canWrite,
    add: addReceivableAction,
    voidIt: voidReceivableAction,
    canDefer: can(actor, "billing.deferral.write"),
    defer: requestDeferralAction,
    deferrals,
  };
}
