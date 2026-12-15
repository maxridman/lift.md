import { listBuyers, listRequests, type RequestStatus } from "@/modules/procurement";
import { RequestsScreen } from "@/modules/procurement/ui/requests-screen";
import { itemsSummary, REQUEST_TABS, type RequestTab } from "@/modules/procurement/ui/view";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { originLabels, procurementReader, procurementStaffNames } from "../procurement/_lib";
import { createRequestAction } from "../procurement/actions";

const LIMIT = 200;
const STATUSES: Record<RequestTab, RequestStatus[]> = {
  new: ["new"],
  ordered: ["ordered", "partially_received"],
  received: ["received"],
  cancelled: ["cancelled"],
};

/**
 * Purchase requests, one status tab at a time from the URL (procurement.read):
 * Procurement > Purchase Requests, and Installation > Material Requests with
 * only the requests for projects (CRM revision 2 PR G).
 */
export async function RequestsPage({
  locale,
  query,
  projectsOnly = false,
}: {
  locale: string;
  query: { tab?: string; late?: string };
  projectsOnly?: boolean;
}) {
  const actor = await procurementReader(locale);
  const asked = query.tab;
  const tab: RequestTab = REQUEST_TABS.includes(asked as RequestTab)
    ? (asked as RequestTab)
    : "new";
  // `late=1` on the ordered tab (the overview's link): expected before today.
  const late = tab === "ordered" && query.late === "1";
  const rows = await listRequests(getDb(), actor, {
    statuses: STATUSES[tab],
    expectedBefore: late ? todayInChisinau(new Date()) : undefined,
    projectsOnly,
    limit: LIMIT,
  });
  const canCreate = can(actor, "procurement.request.create");
  const [origins, names, buyers] = await Promise.all([
    originLabels(
      actor,
      locale,
      rows.map((r) => r.request),
    ),
    procurementStaffNames(actor),
    canCreate && !projectsOnly ? listBuyers(getDb(), actor) : [],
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
      canCreate={canCreate}
      create={createRequestAction}
      buyers={buyers.map((b) => ({ value: b.id, label: b.name }))}
      projectsOnly={projectsOnly}
    />
  );
}
