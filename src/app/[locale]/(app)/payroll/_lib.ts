import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { type ActorContext, can } from "@/platform/actor";
import { newId } from "@/platform/ids";

/**
 * The signed-in actor with payroll.read (an explicit-only grant, ADR-061);
 * without it the payroll pages do not exist.
 */
export async function payrollReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "payroll.read")) notFound();
  return actor;
}

/** "YYYY-MM" or 404. */
export function monthParam(value: string): string {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) notFound();
  return value;
}
