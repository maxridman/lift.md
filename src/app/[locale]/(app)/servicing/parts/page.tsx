import { listRequestedParts } from "@/modules/servicing";
import { PartsQueueScreen } from "@/modules/servicing/ui/queue-screens";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { queueElevators, servicingReader } from "../_lib";
import { approvePartAction, rejectPartAction } from "../actions";

export const dynamic = "force-dynamic";

/** Servicing: parts requested from the field, for the Head of Servicing to approve. */
export default async function PartsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await servicingReader(locale);
  const items = await listRequestedParts(getDb(), actor);
  const elevators = await queueElevators(
    actor,
    items.map((i) => i.elevatorId),
  );
  return (
    <PartsQueueScreen
      items={items}
      elevators={elevators}
      canApprove={can(actor, "servicing.parts.approve")}
      canOrder={can(actor, "procurement.request.create")}
      actions={{ approve: approvePartAction, reject: rejectPartAction }}
    />
  );
}
