import { listRequests, type RequestStatus } from "@/modules/procurement";
import { RequestsScreen } from "@/modules/procurement/ui/requests-screen";
import { itemsSummary, REQUEST_TABS, type RequestTab } from "@/modules/procurement/ui/view";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { originLabels, procurementReader, procurementStaffNames } from "../_lib";
import { createRequestAction } from "../actions";

export const dynamic = "force-dynamic";

const LIMIT = 200;
const STATUSES: Record<RequestTab, RequestStatus[]> = {
  new: ["new"],
  ordered: ["ordered", "partially_received"],
  received: ["received"],
  cancelled: ["cancelled"],
};

/** Procurement: purchase requests, one status tab at a time from the URL (procurement.read). */
export default async function RequestsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string; late?: string }>;
}) {
  const { locale } = await params;
  const actor = await procurementReader(locale);
  const query = await searchParams;
  const asked = query.tab;
  const tab: RequestTab = REQUEST_TABS.includes(asked as RequestTab)
    ? (asked as RequestTab)
    : "new";
  // `late=1` on the ordered tab (the overview's link): expected before today.
  const late = tab === "ordered" && query.late === "1";
  const rows = await listRequests(getDb(), actor, {
    statuses: STATUSES[tab],
    expectedBefore: late ? todayInChisinau(new Date()) : undefined,
    limit: LIMIT,
  });
  const [origins, names] = await Promise.all([
    originLabels(
      actor,
      locale,
      rows.map((r) => r.request),
    ),
    procurementStaffNames(actor),
  ]);
  return (
    <RequestsScreen
      tab={tab}
      late={late}
      limit={LIMIT}
      rows={rows.map(({ request: r, supplierName, lineCount, firstItem }) => ({
        id: r.id,
        number: r.number,
        status: r.status as RequestStatus,
        origin: origins.get(r.id) ?? "",
        items: itemsSummary(firstItem, lineCount),
        supplier: supplierName,
        requester: names.get(r.requestedBy) ?? "",
        neededBy: r.neededBy,
        createdAt: r.createdAt.toISOString(),
      }))}
      canCreate={can(actor, "procurement.request.create")}
      create={createRequestAction}
    />
  );
}
