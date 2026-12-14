import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { getProject } from "@/modules/projects";
import { describeElevators } from "@/modules/register";
import { IDLE_REASONS, listReportedIdlePeriods } from "@/modules/servicing";
import { getReportActivity, listQueries } from "@/modules/telegram";
import {
  type QueriesLabels,
  QueriesScreen,
  type QueriesSection,
} from "@/modules/telegram/ui/queries-screen";
import { type ActorContext, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import {
  confirmQueryAction,
  rejectQueryAction,
  resolveQueryAction,
} from "../admin/telegram/actions";

const PERMISSION = {
  maintenance: "telegram.review.maintenance",
  installation: "telegram.review.installation",
} as const;

/**
 * Maintenance Queries (Servicing) and Installation Queries (Projects), M5
 * phase 8: one page body for both menus. Without the section's review
 * permission the page does not exist; lift and project names come from
 * their modules only when the reviewer may read them.
 */
export async function QueriesPage({
  locale,
  section,
}: {
  locale: string;
  section: QueriesSection;
}) {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, PERMISSION[section])) notFound();
  const db = getDb();
  // Stops set from Telegram apply at once (ADR-063) and wait for the Head of
  // Servicing; the lift's card shows them (Max, 2026-12-14).
  const [{ reports, full }, stops, activity] = await Promise.all([
    listQueries(db, actor, { section }),
    section === "maintenance" && can(actor, "servicing.read")
      ? listReportedIdlePeriods(db, actor)
      : [],
    getReportActivity(db, actor, { section }),
  ]);
  const [labels, t] = await Promise.all([
    queryLabels(actor, reports, stops),
    getTranslations("servicing.idleReasons"),
  ]);
  const idleReasons = IDLE_REASONS.map((value) => ({ value, label: t(value) }));
  return (
    <QueriesScreen
      section={section}
      reports={reports}
      full={full}
      labels={labels}
      idleReasons={idleReasons}
      stops={stops.map(({ id, elevatorId, from, reason, reportedAt }) => ({
        id,
        elevatorId,
        from,
        reason,
        reportedAt,
      }))}
      activity={activity}
      today={todayInChisinau(new Date())}
      actions={{
        confirm: confirmQueryAction,
        reject: rejectQueryAction,
        resolve: resolveQueryAction,
      }}
    />
  );
}

async function queryLabels(
  actor: ActorContext,
  reports: { target: { kind: string; elevatorId?: string; projectId?: string } }[],
  stops: readonly { elevatorId: string }[],
): Promise<QueriesLabels> {
  const elevatorIds = [
    ...new Set([
      ...reports.flatMap((r) => (r.target.elevatorId ? [r.target.elevatorId] : [])),
      ...stops.map((p) => p.elevatorId),
    ]),
  ];
  const projectIds = [
    ...new Set(reports.flatMap((r) => (r.target.projectId ? [r.target.projectId] : []))),
  ];
  const db = getDb();
  const [elevators, projects] = await Promise.all([
    elevatorIds.length > 0 && can(actor, "register.read")
      ? describeElevators(db, actor, { ids: elevatorIds })
      : [],
    projectIds.length > 0 && can(actor, "projects.read")
      ? Promise.all(
          projectIds.map((id) =>
            getProject(db, actor, { id }).then(
              (p) => p.project,
              () => null,
            ),
          ),
        )
      : [],
  ]);
  return {
    elevators: Object.fromEntries(
      elevators.map((l) => [
        l.id,
        { internalCode: l.internalCode, address: l.address, clientName: l.clientName },
      ]),
    ),
    projects: Object.fromEntries(
      projects.flatMap((p) => (p ? [[p.id, { number: p.number, title: p.title }]] : [])),
    ),
  };
}
