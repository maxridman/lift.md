import { listBuyers } from "@/modules/procurement";
import { listRequestedParts, listUnpricedParts } from "@/modules/servicing";
import { PartsQueueScreen } from "@/modules/servicing/ui/queue-screens";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { queueElevators, servicingReader } from "../_lib";
import { approvePartAction, pricePartAction, rejectPartAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Servicing: parts requested from the field, for the Head of Servicing to
 * approve, and approved parts still waiting for the accountant's price
 * (`#awaiting-price`, CRM revision 1, remark 2).
 */
export default async function PartsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await servicingReader(locale);
  const db = getDb();
  const canOrder = can(actor, "procurement.request.create");
  const [items, unpriced, buyers] = await Promise.all([
    listRequestedParts(db, actor),
    listUnpricedParts(db, actor),
    canOrder && can(actor, "servicing.parts.approve") ? listBuyers(db, actor) : [],
  ]);
  const elevators = await queueElevators(
    actor,
    [...items, ...unpriced].map((i) => i.elevatorId),
  );
  return (
    <PartsQueueScreen
      items={items}
      unpriced={unpriced}
      elevators={elevators}
      canApprove={can(actor, "servicing.parts.approve")}
      canOrder={canOrder}
      canPrice={can(actor, "billing.statement.generate")}
      buyers={buyers}
      actions={{ approve: approvePartAction, reject: rejectPartAction, price: pricePartAction }}
    />
  );
}
