import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { describeClients, describeContracts } from "@/modules/register";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

/** The signed-in actor with billing.read; without it the billing pages do not exist. */
export async function billingReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "billing.read")) notFound();
  return actor;
}

/** "YYYY-MM" or 404. */
export function monthParam(value: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) notFound();
  return value;
}

/** Contract number and client name per contract id; without register.read, none. */
export async function contractLabels(
  actor: ActorContext,
  ids: readonly string[],
): Promise<Record<string, { number: string; clientName: string; clientId: string }>> {
  if (ids.length === 0 || !can(actor, "register.read")) return {};
  const labels = await describeContracts(getDb(), actor, { ids });
  return Object.fromEntries(
    labels.map((l) => [l.id, { number: l.number, clientName: l.clientName, clientId: l.clientId }]),
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A uuid route segment or 404. */
export function idParam(value: string): string {
  if (!UUID.test(value)) notFound();
  return value;
}

/** Client display names by id; without register.read, none. */
export async function clientNames(
  actor: ActorContext,
  ids: readonly (string | null)[],
): Promise<{ id: string; name: string; idno: string | null }[]> {
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  if (wanted.length === 0 || !can(actor, "register.read")) return [];
  return describeClients(getDb(), actor, { ids: wanted });
}
