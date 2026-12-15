import { RequestsPage } from "../../_lib/requests-page";

export const dynamic = "force-dynamic";

/** Installation > Material Requests: purchase requests for projects (CRM revision 2 PR G). */
export default async function MaterialRequestsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string; late?: string }>;
}) {
  const { locale } = await params;
  return <RequestsPage locale={locale} query={await searchParams} projectsOnly />;
}
