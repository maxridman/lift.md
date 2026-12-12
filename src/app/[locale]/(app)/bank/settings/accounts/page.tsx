import { listBankAccounts } from "@/modules/bank";
import { BankAccountsScreen } from "@/modules/bank/ui/accounts-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { bankReader } from "../../_lib";
import { archiveBankAccountAction, createBankAccountAction } from "../../actions";

export const dynamic = "force-dynamic";

/** Bank settings: the company's own accounts (bank.read; changes need bank.settings.write). */
export default async function BankAccountsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const actor = await bankReader(locale);
  const accounts = await listBankAccounts(getDb(), actor);
  return (
    <BankAccountsScreen
      accounts={accounts.map((a) => ({
        id: a.id,
        iban: a.iban,
        label: a.label,
        bankBic: a.bankBic,
        archived: a.archivedAt !== null,
      }))}
      canWrite={can(actor, "bank.settings.write")}
      create={createBankAccountAction}
      archive={archiveBankAccountAction}
    />
  );
}
