import { QueriesPage } from "../../_lib/queries-page";

export const dynamic = "force-dynamic";

/** Maintenance Queries (M5 phase 8, F13): Telegram reports for the office to confirm or reject. */
export default async function MaintenanceQueriesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  return <QueriesPage locale={locale} section="maintenance" searchParams={await searchParams} />;
}
