import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listMapBuildings } from "@/modules/register";
import { listStoppedElevatorIds } from "@/modules/servicing";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { mapStyles } from "@/platform/map";

import { NearbyScreen } from "../_field/nearby-screen";

export const dynamic = "force-dynamic";

/** "Lifts near me" on the phone (ADR-071), for anyone with `register.map.read`. */
export default async function FieldMapPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user") {
    redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/m/map`)}`);
  }
  if (!can(actor, "register.map.read")) notFound();
  const db = getDb();
  const [map, stopped] = await Promise.all([
    listMapBuildings(db, actor),
    listStoppedElevatorIds(db, actor),
  ]);
  return (
    <NearbyScreen buildings={map.buildings} stoppedIds={stopped} styles={mapStyles(process.env)} />
  );
}
