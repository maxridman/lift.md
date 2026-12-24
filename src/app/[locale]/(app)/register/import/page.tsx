import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";
import { currentActor } from "@/modules/identity";
import { IMPORT_LIMITS, listImportBatches } from "@/modules/register";
import { ImportScreen } from "@/modules/register/ui/import-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { uploadImportAction } from "./actions";

export const dynamic = "force-dynamic";

/** Register import: upload, template, recent imports (register.import). */
export default async function ImportPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor) notFound();
  // Contract files only (Management, ADR-101): their own tab is the import page for them.
  if (!can(actor, "register.import")) {
    if (can(actor, "register.contract.files")) {
      redirect({ href: "/register/import/contract-files", locale });
    }
    notFound();
  }
  const batches = await listImportBatches(getDb(), actor);
  return (
    <ImportScreen
      maxBytes={IMPORT_LIMITS.maxBytes}
      uploadAction={uploadImportAction}
      batches={batches.map((b) => ({
        id: b.id,
        status: b.status as never,
        createdAt: b.createdAt.toISOString(),
        rowCount: b.rowCount,
        errorCount: b.errorCount,
      }))}
    />
  );
}
