import { notFound } from "next/navigation";

import { getRequest, listBuyers, listSuppliers, type RequestStatus } from "@/modules/procurement";
import { RequestScreen } from "@/modules/procurement/ui/request-screen";
import { MailOrigin } from "@/modules/mail/ui/mail-origin";
import { can, type ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { orNotFound } from "../../../register/_lib";
import { mailOrigins } from "../../../mail/_lib";
import { originLabels, procurementReader, procurementStaffNames } from "../../_lib";
import {
  cancelRequestAction,
  markOrderedAction,
  receiveLinesAction,
  setRequestBuyerAction,
} from "../../actions";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The signed-in user, or the user a job acts for. */
const userOf = (actor: ActorContext) =>
  actor.kind === "user" ? actor.userId : (actor.onBehalfOf ?? null);

/** Procurement: one purchase request (procurement.read). */
export default async function RequestPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await procurementReader(locale);
  if (!UUID.test(id)) notFound();
  const db = getDb();
  const detail = await orNotFound(getRequest(db, actor, { id }));
  const r = detail.request;
  const manage = can(actor, "procurement.manage");
  const open = r.status !== "received" && r.status !== "cancelled";
  const [origins, names, suppliers, buyers, mail] = await Promise.all([
    originLabels(actor, locale, [r]),
    procurementStaffNames(actor),
    manage && r.status === "new" ? listSuppliers(db, actor, { limit: 500 }) : [],
    manage && open ? listBuyers(db, actor) : [],
    mailOrigins(db, actor, "purchase_request", [r.id]),
  ]);
  const own = r.requestedBy === userOf(actor);
  const thread = mail.get(r.id);
  return (
    <RequestScreen
      mailOrigin={thread ? <MailOrigin thread={thread} /> : null}
      request={{
        id: r.id,
        number: r.number,
        status: r.status as RequestStatus,
        version: r.version,
        origin: origins.get(r.id) ?? "",
        requester: names.get(r.requestedBy) ?? "",
        assignee: r.assigneeId ? (names.get(r.assigneeId) ?? "") : null,
        assigneeId: r.assigneeId,
        referenceUrl: r.referenceUrl,
        files: detail.files,
        createdAt: r.createdAt.toISOString(),
        neededBy: r.neededBy,
        note: r.note,
        supplier: detail.supplierName,
        orderReference: r.orderReference,
        orderedAt: r.orderedAt?.toISOString() ?? null,
        expectedOn: r.expectedOn,
        receivedAt: r.receivedAt?.toISOString() ?? null,
        cancelReason: r.cancelReason,
        lines: detail.lines.map((l) => ({
          id: l.id,
          name: l.name,
          code: l.code,
          quantity: l.quantity,
          unit: l.unit,
          received: l.quantityReceived,
        })),
      }}
      suppliers={suppliers.map((s) => ({ value: s.id, label: s.name }))}
      buyers={buyers.map((b) => ({ value: b.id, label: b.name }))}
      can={{
        manage,
        cancel: manage || (own && r.status === "new" && can(actor, "procurement.request.create")),
      }}
      actions={{
        order: markOrderedAction,
        receive: receiveLinesAction,
        cancel: cancelRequestAction,
        buyer: setRequestBuyerAction,
      }}
    />
  );
}
