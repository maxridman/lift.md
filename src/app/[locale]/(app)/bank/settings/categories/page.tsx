import { listExpenseRules } from "@/modules/bank";
import { BankCategoriesScreen } from "@/modules/bank/ui/categories-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { bankReader } from "../../_lib";
import { archiveExpenseRuleAction } from "../../actions";
import { categoryLabels, categoryName } from "../../transactions/_names";

export const dynamic = "force-dynamic";

/** Bank settings: categories and remembered rules (bank.read; archive needs bank.settings.write). */
export default async function BankCategoriesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const actor = await bankReader(locale);
  const { all, names } = await categoryLabels(actor, locale);
  const rules = await listExpenseRules(getDb(), actor);
  return (
    <BankCategoriesScreen
      categories={all.map((c) => ({
        id: c.id,
        name: categoryName(c, locale),
        appliesTo: c.appliesTo as "debit" | "credit" | "both",
        archived: c.archivedAt !== null,
      }))}
      rules={rules.map((r) => ({
        id: r.id,
        category: names.get(r.categoryId) ?? "",
        counterpartyIban: r.counterpartyIban,
        counterpartyIdno: r.counterpartyIdno,
        purposeContains: r.purposeContains,
        createdAt: r.createdAt.toISOString(),
      }))}
      canWrite={can(actor, "bank.settings.write")}
      archive={archiveExpenseRuleAction}
    />
  );
}
