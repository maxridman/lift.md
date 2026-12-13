import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import type { PurchaseRequest } from "@/modules/procurement";
import { getProject } from "@/modules/projects";
import { describeElevators } from "@/modules/register";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

/** The signed-in actor with procurement.read; without it the procurement pages do not exist. */
export async function procurementReader(locale: string): Promise<ActorContext> {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "procurement.read")) notFound();
  return actor;
}

/** Names of staff who request or see procurement (as far as the reader may list them). */
export async function procurementStaffNames(actor: ActorContext): Promise<Map<string, string>> {
  const permissions = (["procurement.read", "procurement.request.create"] as const).filter((p) =>
    can(actor, p),
  );
  const lists = await Promise.all(
    permissions.map((permission) => listStaff(getDb(), actor, { permission })),
  );
  return new Map(lists.flat().map((s) => [s.id, s.name]));
}

/** "Project PRJ-0001", "Servicing, LFT-012" or "Office" for each request, as far as the reader can see. */
export async function originLabels(
  actor: ActorContext,
  locale: string,
  requests: readonly PurchaseRequest[],
): Promise<Map<string, string>> {
  const t = await getTranslations({ locale, namespace: "procurement.requests.origins" });
  const db = getDb();
  const projects = new Map<string, string>();
  const projectIds = [...new Set(requests.map((r) => r.projectId).filter((id) => id !== null))];
  if (can(actor, "projects.read") && projectIds.length > 0) {
    const found = await Promise.all(
      projectIds.map((id) => getProject(db, actor, { id }).catch(() => null)),
    );
    for (const p of found) if (p) projects.set(p.project.id, p.project.number);
  }
  const elevatorIds = [...new Set(requests.map((r) => r.elevatorId).filter((id) => id !== null))];
  const elevators = new Map<string, string>();
  if (can(actor, "register.read") && elevatorIds.length > 0) {
    for (const e of await describeElevators(db, actor, { ids: elevatorIds })) {
      elevators.set(e.id, `${e.internalCode} · ${e.address}`);
    }
  }
  return new Map(
    requests.map((r) => {
      if (r.originType === "project_stage") {
        return [
          r.id,
          t("project_stage", { number: (r.projectId && projects.get(r.projectId)) || "…" }),
        ];
      }
      if (r.originType === "spare_part") {
        return [
          r.id,
          t("spare_part", { elevator: (r.elevatorId && elevators.get(r.elevatorId)) || "…" }),
        ];
      }
      return [r.id, t("manual")];
    }),
  );
}
