import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listMapBuildings } from "@/modules/register";
import { MapScreen } from "@/modules/register/ui/map-screen";
import { listMyElevatorIds, listStoppedElevatorIds } from "@/modules/servicing";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { mapStyles } from "@/platform/map";

export const dynamic = "force-dynamic";

/**
 * Register > Map (ADR-071): every pinned building for anyone with
 * `register.map.read`; red pins come from servicing's stops today, and
 * "Only my lifts" from the viewer's assignments when they have any.
 */
export default async function MapPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "register.map.read")) notFound();
  const building = (await searchParams).building;
  const db = getDb();
  const [map, stopped, mine] = await Promise.all([
    listMapBuildings(db, actor),
    listStoppedElevatorIds(db, actor),
    actor.kind === "user" && can(actor, "servicing.read") ? listMyElevatorIds(db, actor) : null,
  ]);
  return (
    <MapScreen
      buildings={map.buildings}
      unpinned={map.unpinned}
      stoppedIds={stopped}
      myElevatorIds={mine && mine.length > 0 ? mine : null}
      styles={mapStyles(process.env)}
      canWrite={can(actor, "register.location.write")}
      initialSelected={typeof building === "string" ? building : null}
    />
  );
}
