import { canSeeFees, getElevator, getElevatorQr } from "@/modules/register";
import { ElevatorDetailScreen } from "@/modules/register/ui/elevator-detail-screen";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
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
  const qr = await getElevatorQr(getDb(), actor, id, serverEnv().QR_BASE_URL);
  return (
    <>
      <ElevatorDetailScreen elevator={elevator} feesVisible={canSeeFees(actor)} qr={qr} />
      <EntityHistoryCard actor={actor} query={{ entityType: "elevator", entityId: elevator.id }} />
    </>
  );
}
