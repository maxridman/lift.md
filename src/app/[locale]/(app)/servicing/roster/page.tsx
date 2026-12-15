import { RosterPage } from "../../_lib/roster-page";

export const dynamic = "force-dynamic";

/** Maintenance Roster (Servicing), CRM revision 2 PR C (ADR-081): one row per technician, one column per day. */
export default async function MaintenanceRosterPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ week?: string }>;
}) {
  const { locale } = await params;
  const { week } = await searchParams;
  return <RosterPage locale={locale} team="maintenance" week={week} />;
}
