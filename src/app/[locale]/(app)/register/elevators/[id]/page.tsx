import { listRequests, type RequestStatus } from "@/modules/procurement";
import { RequestsCard } from "@/modules/procurement/ui/requests-card";
import { itemsSummary } from "@/modules/procurement/ui/view";
import { canSeeFees, getElevator, getElevatorQr } from "@/modules/register";
import { ElevatorDetailScreen } from "@/modules/register/ui/elevator-detail-screen";
import { getElevatorHistory } from "@/modules/servicing";
import { ServicingHistory } from "@/modules/servicing/ui/servicing-history";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
import { loadServicingHistoryAction } from "../../../servicing/actions";
import { orNotFound, registerReader } from "../../_lib";

export const dynamic = "force-dynamic";

/** Register: one elevator. */
export default async function ElevatorPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  const actor = await registerReader(locale);
  const elevator = await orNotFound(getElevator(getDb(), actor, id));
  const [qr, servicing, requests] = await Promise.all([
    getElevatorQr(getDb(), actor, id, serverEnv().QR_BASE_URL),
    can(actor, "servicing.read")
      ? getElevatorHistory(getDb(), actor, { elevatorId: elevator.id })
      : null,
    can(actor, "procurement.read")
      ? listRequests(getDb(), actor, { elevatorId: elevator.id, limit: 50 })
      : null,
  ]);
  return (
    <>
      <ElevatorDetailScreen elevator={elevator} feesVisible={canSeeFees(actor)} qr={qr} />
      {servicing ? (
        <ServicingHistory
          elevatorId={elevator.id}
          initial={servicing}
          load={loadServicingHistoryAction}
        />
      ) : null}
      {requests ? (
        <RequestsCard
          linked
          requests={requests.map(({ request: r, firstItem, lineCount }) => ({
            id: r.id,
            number: r.number,
            status: r.status as RequestStatus,
            summary: itemsSummary(firstItem, lineCount),
          }))}
        />
      ) : null}
      <EntityHistoryCard actor={actor} query={{ entityType: "elevator", entityId: elevator.id }} />
    </>
  );
}
