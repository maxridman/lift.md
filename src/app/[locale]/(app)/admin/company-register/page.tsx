import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { listSyncRuns } from "@/modules/companydir";
import { requestSyncAction, requestUploadSyncAction } from "@/modules/companydir/actions";
import { ImportReportScreen } from "@/modules/companydir/ui/import-report-screen";
import { currentActor, userNames } from "@/modules/identity";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

export const dynamic = "force-dynamic";

/**
 * Admin: the state-register import runs with live progress, "Run Import Now"
 * and "Upload Register File" (companydir.sync, ADR-062). Without the
 * permission the page does not exist. Requesters' names need audit.read.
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
  const db = getDb();
  const status = await listSyncRuns(db, actor, { limit: 100 });
  const ids = status.runs.flatMap((r) => (r.requestedBy ? [r.requestedBy] : []));
  const names =
    can(actor, "audit.read") && ids.length > 0
      ? Object.fromEntries(await userNames(db, actor, ids))
      : {};
  return (
    <ImportReportScreen
      status={status}
      names={names}
      requestSync={requestSyncAction}
      requestUploadSync={requestUploadSyncAction}
    />
  );
}
