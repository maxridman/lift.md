import { listBankTransactions, listTransactionsSchema } from "@/modules/bank";
import { BankQueueScreen } from "@/modules/bank/ui/transactions-screen";
import { getDb } from "@/platform/db";

import { bankReader } from "../_lib";
import { categoryLabels, clientLabels } from "./_names";

export const dynamic = "force-dynamic";

/** The bank review queue, one tab at a time from the URL (bank.read). */
export default async function BankQueuePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale } = await params;
  const actor = await bankReader(locale);
  const parsed = listTransactionsSchema.safeParse({ tab: (await searchParams).tab });
  const { tab, rows, counts } = await listBankTransactions(
    getDb(),
    actor,
    parsed.success ? parsed.data : {},
  );
  const clients = await clientLabels(
    actor,
    rows.map((r) => r.clientId),
  );
  const { names: categories } = await categoryLabels(actor, locale);
  return (
    <BankQueueScreen
      tab={tab}
      counts={counts}
      rows={rows.map((r) => ({
        id: r.id,
        bookingDate: r.bookingDate,
        direction: r.direction as "credit" | "debit",
        amountBani: r.amountBani.toString(),
        counterpartyName: r.counterpartyName,
        counterpartyIban: r.counterpartyIban,
        purpose: r.purpose,
        status: r.status as never,
        rule: r.rule,
        target: r.clientId
          ? (clients.get(r.clientId) ?? null)
          : r.categoryId
            ? (categories.get(r.categoryId) ?? null)
            : null,
      }))}
    />
  );
}
