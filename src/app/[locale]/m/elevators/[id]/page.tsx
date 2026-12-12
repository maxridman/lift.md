import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { getElevator } from "@/modules/register";
import { FieldElevatorScreen } from "@/modules/register/ui/field-elevator-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { orNotFound } from "../../../(app)/register/_lib";

export const dynamic = "force-dynamic";

/** The phone page a sticker opens (register.read). Outside the desktop shell. */
export default async function FieldElevatorPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "register.read")) notFound();
  const elevator = await orNotFound(getElevator(getDb(), actor, id));
  return <FieldElevatorScreen elevator={elevator} />;
}
