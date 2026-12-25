import { listOngoingIdlePeriods, listReportedIdlePeriods } from "@/modules/servicing";
import { MailOrigin } from "@/modules/mail/ui/mail-origin";
import { IdleQueueScreen } from "@/modules/servicing/ui/queue-screens";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { mailOrigins } from "../../mail/_lib";
import { queueElevators, servicingReader } from "../_lib";
import {
  backInServiceAction,
  confirmIdleAction,
  rejectIdleAction,
  setIdleBillingAction,
} from "../actions";

export const dynamic = "force-dynamic";

/**
 * Servicing: stops reported from the field, for the Head of Servicing to
 * confirm, next to the elevators stopped now (`#stopped-now`; the overview links there).
 */
export default async function IdlePeriodsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await servicingReader(locale);
  const db = getDb();
  const today = todayInChisinau(new Date());
  const [items, ongoing] = await Promise.all([
    listReportedIdlePeriods(db, actor),
    listOngoingIdlePeriods(db, actor, { today }),
  ]);
  const stops = [...items, ...ongoing];
  const [elevators, mail] = await Promise.all([
    queueElevators(
      actor,
      stops.map((i) => i.elevatorId),
    ),
    mailOrigins(
      db,
      actor,
      "idle_period",
      stops.map((i) => i.id),
    ),
  ]);
  return (
    <IdleQueueScreen
      items={items}
      ongoing={ongoing}
      elevators={elevators}
      canConfirm={can(actor, "servicing.idle.confirm")}
      today={today}
      mailOrigins={Object.fromEntries(
        [...mail].map(([id, thread]) => [id, <MailOrigin key={id} thread={thread} />]),
      )}
      actions={{
        confirm: confirmIdleAction,
        reject: rejectIdleAction,
        setBilling: setIdleBillingAction,
        end: backInServiceAction,
      }}
    />
  );
}
