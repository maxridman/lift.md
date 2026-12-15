import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor, listStaff } from "@/modules/identity";
import { getProject, listProjects } from "@/modules/projects";
import { describeElevators, listElevators } from "@/modules/register";
import { IDLE_REASONS, listReportedIdlePeriods } from "@/modules/servicing";
import {
  getReportActivity,
  listAskablePeople,
  listQueries,
  listReportMedia,
  searchReports,
} from "@/modules/telegram";
import {
  type QueriesLabels,
  QueriesScreen,
  type QueriesSection,
} from "@/modules/telegram/ui/queries-screen";
import type { QueriesView } from "@/modules/telegram/ui/queries-search";
import { type ActorContext, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import {
  archiveQueryAction,
  askQueryAction,
  confirmQueryAction,
  makeQueryTaskAction,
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
  searchParams,
}: {
  locale: string;
  section: QueriesSection;
  /** `q` search words, `day` a Chisinau day, `view=media` the photo gallery (PR G). */
  searchParams: Record<string, string | string[] | undefined>;
}) {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, PERMISSION[section])) notFound();
  const db = getDb();
  const { q, day, view } = readParams(searchParams);
  // Stops set from Telegram apply at once (ADR-063) and wait for the Head of
  // Servicing; the lift's card shows them (Max, 2026-12-14).
  const [{ reports, full }, stops, activity] = await Promise.all([
    listQueries(db, actor, { section }),
    section === "maintenance" && can(actor, "servicing.read")
      ? listReportedIdlePeriods(db, actor)
      : [],
    getReportActivity(db, actor, { section }),
  ]);
  const matched = q ? await matchTargets(actor, section, q) : { elevatorIds: [], projectIds: [] };
  const [search, media] = await Promise.all([
    q && view === "problems" ? searchReports(db, actor, { section, q, day, ...matched }) : null,
    view === "media" ? listReportMedia(db, actor, { section, q, day, ...matched }) : null,
  ]);
  // Ask and Make Task (CRM revision 2 T3, ADR-090): who can be asked and given a task.
  const canTask = can(actor, "tasks.work");
  const [askable, assignable] = await Promise.all([
    listAskablePeople(db, actor),
    canTask ? listStaff(db, actor, { permission: "tasks.work" }) : [],
  ]);
  const people = {
    askable,
    assignable: assignable.map(({ id, name }) => ({ id, name })),
    names: Object.fromEntries([...askable, ...assignable].map((p) => [p.id, p.name])),
    me: actor.kind === "user" ? actor.userId : null,
  };
  const [labels, t] = await Promise.all([
    queryLabels(actor, [...reports, ...(search?.hits ?? []), ...(media?.media ?? [])], stops),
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
      view={view}
      q={q}
      day={day}
      search={search}
      media={media}
      actions={{
        confirm: confirmQueryAction,
        reject: rejectQueryAction,
        resolve: resolveQueryAction,
      }}
      cardActions={{
        ask: askQueryAction,
        archive: archiveQueryAction,
        ...(canTask ? { makeTask: makeQueryTaskAction } : {}),
      }}
      people={people}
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

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function readParams(params: Record<string, string | string[] | undefined>): {
  q: string;
  day: string | null;
  view: QueriesView;
} {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const day = one(params.day);
  return {
    q: one(params.q).trim().slice(0, 100),
    day: ISO_DAY.test(day) ? day : null,
    view: one(params.view) === "media" ? "media" : "problems",
  };
}

/**
 * Lifts and projects whose code, address, client or title match the words,
 * found by their own modules (no cross-schema join), when the reviewer may
 * read them; the search then also returns the reports about them.
 */
async function matchTargets(
  actor: ActorContext,
  section: QueriesSection,
  q: string,
): Promise<{ elevatorIds: string[]; projectIds: string[] }> {
  const db = getDb();
  const [elevators, projects] = await Promise.all([
    section === "maintenance" && can(actor, "register.read")
      ? listElevators(db, actor, { q, limit: 200 }).then((p) => p.items.map((e) => e.id))
      : [],
    section === "installation" && can(actor, "projects.read")
      ? listProjects(db, actor, { q, limit: 200 }).then((list) => list.map((p) => p.id))
      : [],
  ]);
  return { elevatorIds: elevators, projectIds: projects };
}
