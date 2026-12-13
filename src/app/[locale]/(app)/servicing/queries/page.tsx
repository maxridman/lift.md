import { QueriesPage } from "../../_lib/queries-page";

export const dynamic = "force-dynamic";

/** Maintenance Queries (M5 phase 8, F13): Telegram reports for the office to confirm or reject. */
export default async function MaintenanceQueriesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  return <QueriesPage locale={locale} section="maintenance" />;
}
