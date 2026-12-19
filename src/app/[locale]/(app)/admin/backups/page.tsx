import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { appBackupArchive } from "@/composition";
import { listBackups } from "@/modules/backups";
import { BackupsScreen } from "@/modules/backups/ui/backups-screen";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";

export const dynamic = "force-dynamic";

/**
 * Administration > Backups (ADR-096): the off-site dumps and their download
 * links. Global Admin only (backups.download); without it the page does not exist.
 */
export default async function BackupsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "backups.download")) notFound();
  const view = await listBackups(actor, appBackupArchive());
  return <BackupsScreen view={view} />;
}
