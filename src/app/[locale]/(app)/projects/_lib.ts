import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import { describeBuildings } from "@/modules/register";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

/** The signed-in actor with projects.read; without it the projects pages do not exist. */
export async function projectsReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "projects.read")) notFound();
  return actor;
}

export interface Staff {
  id: string;
  name: string;
  roleCode: string;
}

/** People who can see projects (managers, assignees, comment authors). */
export async function projectStaff(actor: ActorContext): Promise<Staff[]> {
  return listStaff(getDb(), actor, { permission: "projects.read" });
}

/** "Client · street, locality" for the given buildings (register.read; else empty). */
export async function siteLabels(
  actor: ActorContext,
  buildingIds: readonly string[],
): Promise<Map<string, string>> {
  if (!can(actor, "register.read") || buildingIds.length === 0) return new Map();
  const rows = await describeBuildings(getDb(), actor, { ids: buildingIds });
  return new Map(rows.map((b) => [b.id, `${b.clientName} · ${b.addressLine}, ${b.locality}`]));
}

/** A role's display name for departments (built-in roles translated, others by code). */
export async function departmentLabeller(locale: string) {
  const t = await getTranslations({ locale, namespace: "roles" });
  return (code: string) => (t.has(code) ? t(code) : code);
}
