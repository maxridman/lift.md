import { listBankTransactions, listTransactionsSchema } from "@/modules/bank";
import { BankQueueScreen } from "@/modules/bank/ui/transactions-screen";
import { formatMonth, type UiLocale } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { bankReader } from "../_lib";
import { categoryLabels, categoryName, clientLabels } from "./_names";

export const dynamic = "force-dynamic";

/** The bank review queue, one tab at a time from the URL (bank.read). */
export default async function BankQueuePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string; category?: string; month?: string }>;
}) {
  const { locale } = await params;
  const actor = await bankReader(locale);
  const query = await searchParams;
  const parsed = listTransactionsSchema.safeParse({
    tab: query.tab,
    category: query.category,
    month: query.month,
  });
  const filter = parsed.success
    ? parsed.data
    : { tab: undefined, category: undefined, month: undefined };
  const { tab, rows, counts } = await listBankTransactions(getDb(), actor, filter);
  const clients = await clientLabels(
    actor,
    rows.map((r) => r.clientId),
  );
  const { all, names: categories } = await categoryLabels(actor, locale);
  const byCode = all.find((c) => c.code === filter.category);
  return (
    <BankQueueScreen
      tab={tab}
      counts={counts}
      narrowed={
        filter.category || filter.month
          ? {
              category: filter.category
                ? byCode
                  ? categoryName(byCode, locale)
                  : filter.category
                : null,
              month: filter.month ? formatMonth(filter.month, locale as UiLocale) : null,
            }
          : null
      }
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
