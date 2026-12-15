import { RequestsPage } from "../../_lib/requests-page";

export const dynamic = "force-dynamic";

/** Procurement > Purchase Requests (procurement.read). */
export default async function PurchaseRequestsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string; late?: string }>;
}) {
  const { locale } = await params;
  return <RequestsPage locale={locale} query={await searchParams} />;
}
