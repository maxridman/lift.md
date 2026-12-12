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
  const [qr, servicing] = await Promise.all([
    getElevatorQr(getDb(), actor, id, serverEnv().QR_BASE_URL),
    can(actor, "servicing.read")
      ? getElevatorHistory(getDb(), actor, { elevatorId: elevator.id })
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
      <EntityHistoryCard actor={actor} query={{ entityType: "elevator", entityId: elevator.id }} />
    </>
  );
}
