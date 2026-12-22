import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { attachContractFilesAction, previewContractFilesAction } from "@/modules/register/actions";
import { ContractFilesImportScreen } from "@/modules/register/ui/contract-files-import-screen";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";

export const dynamic = "force-dynamic";

/**
 * Register > Import > Contract files (ADR-101): bulk upload of the signed
 * maintenance contracts, matched to contracts by the number in the file
 * name (register.contract.files).
 */
export default async function ContractFilesImportPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  setRequestLocale((await params).locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "register.contract.files")) notFound();
  return (
    <ContractFilesImportScreen
      preview={previewContractFilesAction}
      attach={attachContractFilesAction}
    />
  );
}
