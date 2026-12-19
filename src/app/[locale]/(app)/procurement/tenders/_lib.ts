import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import { type ActorContext, can, type PermissionCode } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

/** The signed-in actor holding `permission`; without it the tenders pages don't exist. */
export async function tendersActor(
  locale: string,
  permission: PermissionCode = "tenders.read",
): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, permission)) notFound();
  return actor;
}

/** Names of staff who see tenders (leads and deciders all hold tenders.read). */
export async function tenderStaffNames(actor: ActorContext): Promise<Map<string, string>> {
  const staff = await listStaff(getDb(), actor, { permission: "tenders.read" });
  return new Map(staff.map((s) => [s.id, s.name]));
}

export const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);
export const baniText = (v: bigint | null): string | null => (v === null ? null : v.toString());
