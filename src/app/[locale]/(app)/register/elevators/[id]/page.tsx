import { canSeeFees, getElevator } from "@/modules/register";
import { ElevatorDetailScreen } from "@/modules/register/ui/elevator-detail-screen";
import { getDb } from "@/platform/db";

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
  return <ElevatorDetailScreen elevator={elevator} feesVisible={canSeeFees(actor)} />;
}
