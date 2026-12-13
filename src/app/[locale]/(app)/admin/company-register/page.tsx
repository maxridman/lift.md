import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { listSnapshots } from "@/modules/companydir";
import { requestSyncAction } from "@/modules/companydir/actions";
import { ImportReportScreen } from "@/modules/companydir/ui/import-report-screen";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

export const dynamic = "force-dynamic";

/**
 * Admin: the state-register import report and "Run Import Now"
 * (companydir.sync, ADR-062). Without the permission the page does not exist.
 */
export default async function CompanyRegisterPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "companydir.sync")) notFound();
  const snapshots = await listSnapshots(getDb(), actor, { limit: 100 });
  return <ImportReportScreen snapshots={snapshots} requestSync={requestSyncAction} />;
}
