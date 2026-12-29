import { notFound } from "next/navigation";

import { listActs, listPeriods } from "@/modules/billing";
import { ActEditsScreen } from "@/modules/billing/ui/act-edits-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { billingReader, clientNames, monthParam } from "../_lib";
import {
  checkActsAction,
  findBuildingsAction,
  findElevatorsAction,
  recallActEditsAction,
  saveActEditsAction,
  sendActEditsAction,
} from "./actions";

export const dynamic = "force-dynamic";

/** Billing > Edit Acts: a month's draft acts in one grid (billing.act_edit.write). */
export default async function ActEditsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ month?: string; q?: string }>;
}) {
  const { locale } = await params;
  const actor = await billingReader(locale);
  if (!can(actor, "billing.act_edit.write")) notFound();
  const open = (await listPeriods(getDb(), actor)).filter((p) => p.status !== "closed");
  const { month: asked, q } = await searchParams;
  const drafts = open.find((p) => p.status !== "not_generated");
  const month = asked ? monthParam(asked) : (drafts ?? open[0])?.month;
  if (!month) notFound();
  const acts = await listActs(getDb(), actor, { month });
  const names = await clientNames(
    actor,
    acts.map((a) => a.clientId),
  );
  const clients = Object.fromEntries(names.map((n) => [n.id, n.name]));
  const byName = new Intl.Collator(locale, { numeric: true });
  const sorted = [...acts].sort(
    (a, b) =>
      byName.compare(clients[a.clientId] ?? "", clients[b.clientId] ?? "") ||
      byName.compare(a.act?.number ?? "", b.act?.number ?? ""),
  );
  return (
    <ActEditsScreen
      key={month}
      month={month}
      months={[...new Set([month, ...open.map((p) => p.month)])].sort().reverse()}
      acts={sorted}
      clients={clients}
      search={q}
      actions={{
        save: saveActEditsAction,
        send: sendActEditsAction,
        recall: recallActEditsAction,
        check: checkActsAction,
        findElevators: findElevatorsAction,
        findBuildings: findBuildingsAction,
      }}
    />
  );
}
