import { getBankTransaction } from "@/modules/bank";
import { listBilledClientIds } from "@/modules/billing";
import { BankLineScreen } from "@/modules/bank/ui/transactions-screen";
import { describeClients } from "@/modules/register";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
import { orNotFound } from "../../../register/_lib";
import { bankReader } from "../../_lib";
import {
  assignCategoryAction,
  confirmSuggestionAction,
  matchManuallyAction,
  rejectSuggestionAction,
  reverseMatchAction,
} from "../../actions";
import { categoryLabels, clientLabels } from "../_names";

export const dynamic = "force-dynamic";

/** One bank line: facts, suggestions, decisions and history (bank.read; deciding needs more). */
export default async function BankLinePage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await bankReader(locale);
  const db = getDb();
  const view = await orNotFound(getBankTransaction(db, actor, { id }));
  const perms = {
    match: can(actor, "bank.match"),
    payments: can(actor, "billing.payment.write"),
    assign: can(actor, "bank.expense.assign"),
    remember: can(actor, "bank.settings.write"),
  };
  const pickable =
    perms.match && perms.payments && can(actor, "register.read")
      ? (await describeClients(db, actor, { ids: await listBilledClientIds(db, actor) })).toSorted(
          (a, b) => a.name.localeCompare(b.name, locale),
        )
      : [];
  const names = await clientLabels(actor, [
    ...view.suggestions.map((s) => s.clientId),
    ...view.matches.map((m) => m.clientId),
  ]);
  const { all, names: categories } = await categoryLabels(actor, locale);
  const nameOf = (clientId: string | null, categoryId: string | null) =>
    clientId
      ? (names.get(clientId) ?? "—")
      : categoryId
        ? (categories.get(categoryId) ?? "—")
        : "—";
  const { line } = view;
  return (
    <>
      <BankLineScreen
        line={{
          id: line.id,
          bookingDate: line.bookingDate,
          direction: line.direction as "credit" | "debit",
          amountBani: line.amountBani.toString(),
          status: line.status as never,
          counterpartyName: line.counterpartyName,
          counterpartyIban: line.counterpartyIban,
          counterpartyIdno: line.counterpartyIdno,
          purpose: line.purpose,
          documentNumber: line.documentNumber,
          account: view.account?.label ?? null,
          suggestions: view.suggestions.map((s) => ({
            id: s.id,
            rule: s.rule,
            kind: s.clientId ? "client" : "category",
            target: nameOf(s.clientId, s.categoryId),
            planCount: s.plan.length,
            planBani: s.plan.reduce((t, a) => t + a.amountBani, 0n).toString(),
          })),
          decisions: view.matches.map((m) => ({
            id: m.id,
            kind: m.kind as "client_payment" | "category",
            target: nameOf(m.clientId, m.categoryId),
            rule: m.rule,
            auto: m.auto,
            paymentId: can(actor, "billing.read") ? m.paymentId : null,
            decidedAt: m.decidedAt.toISOString(),
            reversedAt: m.reversedAt?.toISOString() ?? null,
            reverseReason: m.reverseReason,
          })),
        }}
        clients={pickable}
        categories={all
          .filter((c) => c.archivedAt === null)
          .map((c) => ({ id: c.id, name: categories.get(c.id)!, appliesTo: c.appliesTo }))
          .toSorted((a, b) => a.name.localeCompare(b.name, locale))}
        can={perms}
        actions={{
          confirm: confirmSuggestionAction,
          reject: rejectSuggestionAction,
          reverse: reverseMatchAction,
          matchByHand: matchManuallyAction,
          categorize: assignCategoryAction,
        }}
      />
      <EntityHistoryCard
        actor={actor}
        query={{ entityType: "bank_transaction", entityId: line.id }}
      />
    </>
  );
}
