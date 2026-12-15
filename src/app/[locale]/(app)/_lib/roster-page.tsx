import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listProjects } from "@/modules/projects";
import { listElevators } from "@/modules/register";
import { canOpenRoster, getRosterWeek, type Team } from "@/modules/roster";
import { RosterScreen } from "@/modules/roster/ui/roster-screen";
import { type ActorContext, can } from "@/platform/actor";
import { addDays } from "@/platform/dates";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { sortByLabel } from "@/ui";

import { assignCrewAction, assignVisitAction, cancelRosterEntryAction } from "./roster-actions";

const PATH = { maintenance: "/servicing/roster", installation: "/projects/roster" } as const;
/** Lifts offered when planning a visit: the register has ~600 (pages of 200). */
const LIFT_PAGES = 6;

/**
 * Maintenance Roster (Servicing) and Installation Roster (Projects), CRM
 * revision 2 PR C (ADR-081): one page body for both menus. Without a roster
 * right the page does not exist; a team member sees only their own row.
 */
export async function RosterPage({
  locale,
  team,
  week,
}: {
  locale: string;
  team: Team;
  week: string | undefined;
}) {
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !canOpenRoster(actor, team)) notFound();
  const day = week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week : undefined;
  const shown = await getRosterWeek(getDb(), actor, { team, week: day });
  const targets = shown.canManage ? await targetsFor(actor, team) : [];
  const base = PATH[team];
  return (
    <RosterScreen
      week={shown}
      prevHref={`${base}?week=${addDays(shown.days[0]!, -7)}`}
      nextHref={`${base}?week=${addDays(shown.days[0]!, 7)}`}
      targets={targets}
      actions={{
        assign: team === "maintenance" ? assignVisitAction : assignCrewAction,
        cancel: cancelRosterEntryAction,
      }}
    />
  );
}

/** Active lifts to plan a visit on, or active projects to put installers on. */
async function targetsFor(actor: ActorContext, team: Team) {
  const db = getDb();
  if (team === "installation") {
    if (!can(actor, "projects.read")) return [];
    const projects = await listProjects(db, actor, { status: "active", limit: 500 });
    return sortByLabel(projects.map((p) => ({ value: p.id, label: `${p.number} · ${p.title}` })));
  }
  const lifts = [];
  let cursor: string | null = null;
  for (let page = 0; page < LIFT_PAGES; page += 1) {
    const result = await listElevators(db, actor, { status: "active", limit: 200, cursor });
    lifts.push(...result.items);
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  return lifts.map((l) => ({
    value: l.id,
    label: `${l.internalCode} · ${[l.addressLine, l.entrance].filter(Boolean).join(", ")}`,
    hint: `${l.clientName}, ${l.locality}`,
  }));
}
