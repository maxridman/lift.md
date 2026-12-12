import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { type ActorContext, can } from "@/platform/actor";
import { newId } from "@/platform/ids";

/** The signed-in actor with bank.read; without it the bank pages do not exist. */
export async function bankReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "bank.read")) notFound();
  return actor;
}
