import { getBankImport } from "@/modules/bank";
import { BankImportDetailScreen } from "@/modules/bank/ui/import-detail-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { orNotFound } from "../../../register/_lib";
import { bankReader } from "../../_lib";
import { commitBankImportAction } from "../../actions";

export const dynamic = "force-dynamic";

/** One statement import: check result, totals per day, lines, commit (bank.read; commit bank.import). */
export default async function BankImportPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await bankReader(locale);
  const imp = await orNotFound(getBankImport(getDb(), actor, id));
  return (
    <BankImportDetailScreen
      canImport={can(actor, "bank.import")}
      commitAction={commitBankImportAction}
      imp={{
        ...imp,
        status: imp.status as never,
        createdAt: imp.createdAt.toISOString(),
        committedAt: imp.committedAt?.toISOString() ?? null,
        creditTotalBani: imp.creditTotalBani?.toString() ?? null,
        debitTotalBani: imp.debitTotalBani?.toString() ?? null,
      }}
    />
  );
}
