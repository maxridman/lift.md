import { listReportedIdlePeriods } from "@/modules/servicing";
import { IdleQueueScreen } from "@/modules/servicing/ui/queue-screens";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { queueElevators, servicingReader } from "../_lib";
import { confirmIdleAction, rejectIdleAction } from "../actions";

export const dynamic = "force-dynamic";

/** Servicing: stops reported from the field, for the Head of Servicing to confirm. */
export default async function IdlePeriodsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await servicingReader(locale);
  const items = await listReportedIdlePeriods(getDb(), actor);
  const elevators = await queueElevators(
    actor,
    items.map((i) => i.elevatorId),
  );
  return (
    <IdleQueueScreen
      items={items}
      elevators={elevators}
      canConfirm={can(actor, "servicing.idle.confirm")}
      actions={{ confirm: confirmIdleAction, reject: rejectIdleAction }}
    />
  );
}
