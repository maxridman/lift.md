import { BANK_IMPORT_MAX_BYTES, listBankImports } from "@/modules/bank";
import { BankImportsScreen } from "@/modules/bank/ui/imports-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { bankReader } from "../_lib";
import { uploadBankStatementAction } from "../actions";

export const dynamic = "force-dynamic";

/** Bank statements: upload (bank.import) and recent imports (bank.read). */
export default async function BankImportsPage({ params }: { params: Promise<{ locale: string }> }) {
  const actor = await bankReader((await params).locale);
  const imports = await listBankImports(getDb(), actor);
  return (
    <BankImportsScreen
      canImport={can(actor, "bank.import")}
      maxBytes={BANK_IMPORT_MAX_BYTES}
      uploadAction={uploadBankStatementAction}
      imports={imports.map((i) => ({
        id: i.id,
        status: i.status as never,
        createdAt: i.createdAt.toISOString(),
        accountLabel: i.accountLabel,
        statementFrom: i.statementFrom,
        statementTo: i.statementTo,
        creditTotalBani: i.creditTotalBani?.toString() ?? null,
        debitTotalBani: i.debitTotalBani?.toString() ?? null,
        newCount: i.newCount,
      }))}
    />
  );
}
