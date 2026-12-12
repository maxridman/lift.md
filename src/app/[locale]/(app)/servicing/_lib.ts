import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { describeElevators } from "@/modules/register";
import type { QueueElevator } from "@/modules/servicing/ui/queue-screens";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

/** The signed-in actor with servicing.read; without it the page does not exist. */
export async function servicingReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "servicing.read")) notFound();
  return actor;
}

/** Elevator codes and addresses for a queue, from the register (only with register.read). */
export async function queueElevators(
  actor: ActorContext,
  ids: string[],
): Promise<Record<string, QueueElevator>> {
  if (ids.length === 0 || !can(actor, "register.read")) return {};
  const labels = await describeElevators(getDb(), actor, { ids: [...new Set(ids)] });
  return Object.fromEntries(
    labels.map((l) => [
      l.id,
      { internalCode: l.internalCode, address: l.address, clientName: l.clientName },
    ]),
  );
}
