import { listOngoingIdlePeriods, listReportedIdlePeriods } from "@/modules/servicing";
import { IdleQueueScreen } from "@/modules/servicing/ui/queue-screens";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { queueElevators, servicingReader } from "../_lib";
import { confirmIdleAction, rejectIdleAction } from "../actions";

export const dynamic = "force-dynamic";

/**
 * Servicing: stops reported from the field, for the Head of Servicing to
 * confirm; `?tab=open` lists the elevators stopped now (the overview links there).
 */
export default async function IdlePeriodsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { locale } = await params;
  const { tab } = await searchParams;
  const actor = await servicingReader(locale);
  const db = getDb();
  const [items, ongoing] = await Promise.all([
    listReportedIdlePeriods(db, actor),
    listOngoingIdlePeriods(db, actor, { today: todayInChisinau(new Date()) }),
  ]);
  const elevators = await queueElevators(
    actor,
    [...items, ...ongoing].map((i) => i.elevatorId),
  );
  return (
    <IdleQueueScreen
      tab={tab === "open" ? "open" : "reported"}
      items={items}
      ongoing={ongoing}
      elevators={elevators}
      canConfirm={can(actor, "servicing.idle.confirm")}
      actions={{ confirm: confirmIdleAction, reject: rejectIdleAction }}
    />
  );
}
