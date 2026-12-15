import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { listTeamMembers } from "@/modules/identity";
import { getProject } from "@/modules/projects";
import { describeElevators } from "@/modules/register";
import { closeRosterTasks, createRosterTask } from "@/modules/tasks";
import {
  actingUser,
  type ActorContext,
  authorize,
  can,
  type PermissionCode,
} from "@/platform/actor";
import { addDays, type IsoDate, todayInChisinau } from "@/platform/dates";
import { type Db, type DbExecutor, inTransaction, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import {
  type EntryRow,
  insertEntries,
  insertVisitedEntry,
  selectCrew,
  selectEntry,
  selectLiveVisit,
  selectPlannedVisitNear,
  selectWeek,
  updateEntryRow,
} from "../db/entries";
import {
  type EntryStatus,
  MAX_CREW_DAYS,
  type ShownStatus,
  shownStatus,
  type Team,
  TEAMS,
  weekOf,
  weekStart,
} from "../engine/roster";
import {
  assignCrewSchema,
  assignVisitSchema,
  cancelEntrySchema,
  rosterWeekSchema,
  visitRecordedSchema,
} from "../schemas";

/**
 * Rosters (CRM revision 2 PR C, ADR-081, Max 2026-12-15): a maintenance
 * roster run by the Head of Servicing and an installation roster run by the
 * Head of Installation, one row per technician. Assigning gives the person a
 * general task (with the bell); a visit recorded in the CRM marks the day
 * Visited. Every change writes an audit row in the same transaction.
 */
export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ_ALL = "roster.read" satisfies PermissionCode;
const RIGHTS = {
  maintenance: { manage: "roster.maintenance.manage", member: "roster.maintenance.member" },
  installation: { manage: "roster.installation.manage", member: "roster.installation.member" },
} as const satisfies Record<Team, { manage: PermissionCode; member: PermissionCode }>;

/** Most projects one week labels (each read once). */
const PROJECT_LABELS = 50;

export interface RosterEntry {
  id: string;
  team: Team;
  personId: string;
  startOn: IsoDate;
  endOn: IsoDate;
  status: ShownStatus;
  version: number;
  note: string | null;
  visitedAt: Date | null;
  /** A lift (maintenance) or a project (installation). */
  target: { kind: "elevator" | "project"; id: string; label: string; detail: string };
}

export interface RosterWeek {
  team: Team;
  days: IsoDate[];
  today: IsoDate;
  people: { id: string; name: string }[];
  entries: RosterEntry[];
  /** The reader assigns and cancels in this roster. */
  canManage: boolean;
  /** The reader sees only their own row (a team member without roster.read). */
  ownOnly: boolean;
}

/** Whether the reader sees everyone in this team's roster or only themselves. */
function readScope(ctx: ActorContext, team: Team): "all" | "own" {
  if (can(ctx, READ_ALL) || can(ctx, RIGHTS[team].manage)) return "all";
  if (can(ctx, RIGHTS[team].member)) return "own";
  throw new Forbidden(READ_ALL);
}

/** Whether the reader may open this team's roster at all (for navigation). */
export function canOpenRoster(ctx: ActorContext, team: Team): boolean {
  const rights: PermissionCode[] = [READ_ALL, RIGHTS[team].manage, RIGHTS[team].member];
  return rights.some((p) => can(ctx, p));
}

/** The week of a team's roster: its people and their live entries, with labels. */
export async function getRosterWeek(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof rosterWeekSchema>,
  deps: Deps = {},
): Promise<RosterWeek> {
  if (!TEAMS.some((team) => canOpenRoster(ctx, team))) throw new Forbidden(READ_ALL);
  const data = rosterWeekSchema.parse(input);
  const scope = readScope(ctx, data.team);
  const today = todayInChisinau(clock(deps));
  const days = weekOf(weekStart(data.week ?? today));
  const me = scope === "own" ? actingUser(ctx, RIGHTS[data.team].member) : undefined;
  const team = await listTeamMembers(db, ctx, { team: data.team });
  const people = (me ? team.filter((p) => p.id === me) : team).map(({ id, name }) => ({
    id,
    name,
  }));
  const rows = await selectWeek(db, {
    team: data.team,
    from: days[0]!,
    to: days[days.length - 1]!,
    personId: me,
  });
  return {
    team: data.team,
    days,
    today,
    people,
    entries: await labelled(db, ctx, rows, today),
    canManage: can(ctx, RIGHTS[data.team].manage),
    ownOnly: scope === "own",
  };
}

/**
 * The reader's own entries for today in every roster they belong to (the bot's
 * /myday, CRM revision 2 T3, ADR-089): maintenance visits, then crew days.
 */
export async function listMyDay(
  db: DbExecutor,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<RosterEntry[]> {
  const teams = TEAMS.filter((team) => can(ctx, RIGHTS[team].member));
  if (teams.length === 0) throw new Forbidden(RIGHTS.maintenance.member);
  const me = actingUser(ctx, RIGHTS[teams[0]!].member);
  const today = todayInChisinau(clock(deps));
  const rows: EntryRow[] = [];
  for (const team of teams) {
    rows.push(...(await selectWeek(db, { team, from: today, to: today, personId: me })));
  }
  return labelled(db, ctx, rows, today);
}

const UNKNOWN = { label: "—", detail: "" };

/** Lift codes and addresses, project numbers and titles, for the entries shown. */
async function labelled(
  db: DbExecutor,
  ctx: ActorContext,
  rows: EntryRow[],
  today: IsoDate,
): Promise<RosterEntry[]> {
  const elevatorIds = [...new Set(rows.flatMap((r) => (r.elevatorId ? [r.elevatorId] : [])))];
  const projectIds = [...new Set(rows.flatMap((r) => (r.projectId ? [r.projectId] : [])))];
  const lifts = new Map(
    (elevatorIds.length > 0 ? await describeElevators(db, ctx, { ids: elevatorIds }) : []).map(
      (l) => [l.id, { label: l.internalCode, detail: l.address }],
    ),
  );
  const projects = new Map<string, { label: string; detail: string }>();
  if (can(ctx, "projects.read")) {
    for (const id of projectIds.slice(0, PROJECT_LABELS)) {
      try {
        const { project } = await getProject(db, ctx, { id });
        projects.set(id, { label: project.number, detail: project.title });
      } catch (e) {
        // One project the reader can't open must not hide the whole week.
        if (!(e instanceof NotFound || e instanceof Forbidden)) throw e;
      }
    }
  }
  return rows.map((r) => {
    const target = r.elevatorId
      ? { kind: "elevator" as const, id: r.elevatorId, ...(lifts.get(r.elevatorId) ?? UNKNOWN) }
      : {
          kind: "project" as const,
          id: r.projectId!,
          ...(projects.get(r.projectId!) ?? UNKNOWN),
        };
    const team = r.team as Team;
    return {
      id: r.id,
      team,
      personId: r.personId,
      startOn: r.startOn,
      endOn: r.endOn,
      status: shownStatus({ status: r.status as EntryStatus, team, endOn: r.endOn }, today),
      version: r.version,
      note: r.note,
      visitedAt: r.visitedAt,
      target,
    };
  });
}

/** The person must be in the team (hold its member right) to get an entry. */
async function assertMembers(
  db: DbExecutor,
  ctx: ActorContext,
  team: Team,
  personIds: readonly string[],
): Promise<void> {
  const members = new Set((await listTeamMembers(db, ctx, { team })).map((p) => p.id));
  if (personIds.some((id) => !members.has(id))) {
    const path = team === "maintenance" ? "personId" : "personIds";
    throw new Conflict("not_team_member", [{ path, code: "not_team_member" }]);
  }
}

function assertNotPast(day: IsoDate, now: Date, path: string): void {
  if (day < todayInChisinau(now))
    throw new Conflict("day_in_past", [{ path, code: "day_in_past" }]);
}

async function mapEntryConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23505" && pg.constraint === "entry_visit_live_uq") {
      throw new Conflict("visit_exists", [{ path: "elevatorId", code: "visit_exists" }]);
    }
    if (pg?.code === "23505" && pg.constraint === "entry_crew_live_uq") {
      throw new Conflict("crew_exists", [{ path: "personIds", code: "crew_exists" }]);
    }
    throw error;
  }
}

/**
 * The Head of Servicing plans a visit: a Planned entry for the technician,
 * that day and lift, and a task due that day (bell notification).
 */
export async function assignVisit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof assignVisitSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  const manage = RIGHTS.maintenance.manage;
  authorize(ctx, manage);
  const data = assignVisitSchema.parse(input);
  const by = actingUser(ctx, manage);
  const at = clock(deps);
  assertNotPast(data.day, at, "day");
  await assertMembers(db, ctx, "maintenance", [data.personId]);
  const [lift] = await describeElevators(db, ctx, { ids: [data.elevatorId] });
  if (!lift) throw new NotFound();
  const id = newId(at);
  await mapEntryConflicts(() =>
    inTransaction(db, async (tx) => {
      await insertEntries(tx, [
        {
          id,
          team: "maintenance",
          personId: data.personId,
          startOn: data.day,
          endOn: data.day,
          elevatorId: data.elevatorId,
          status: "planned",
          note: data.note,
          createdBy: by,
          createdAt: at,
          updatedBy: by,
          updatedAt: at,
        },
      ]);
      await createRosterTask(
        tx,
        ctx,
        {
          assigneeId: data.personId,
          title: `${lift.internalCode} · ${lift.address}`.slice(0, 200),
          description: data.note,
          entryId: id,
          dueOn: data.day,
          elevatorId: data.elevatorId,
        },
        deps,
      );
      await recordAudit(tx, ctx, {
        action: "roster.visit.assign",
        entityType: "roster_entry",
        entityId: id,
        before: null,
        after: { personId: data.personId, elevatorId: data.elevatorId, day: data.day },
      });
    }),
  );
  return { id };
}

/**
 * The Head of Installation puts installers on a project for a stretch of
 * days: an entry and a task for each, which also opens the crew gate before
 * Installation (projects' CrewPolicy).
 */
export async function assignCrew(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof assignCrewSchema>,
  deps: Deps = {},
): Promise<{ ids: string[] }> {
  const manage = RIGHTS.installation.manage;
  authorize(ctx, manage);
  const data = assignCrewSchema.parse(input);
  const by = actingUser(ctx, manage);
  const at = clock(deps);
  assertNotPast(data.startOn, at, "startOn");
  if (data.endOn > addDays(data.startOn, MAX_CREW_DAYS - 1)) {
    throw new Conflict("stretch_too_long", [{ path: "endOn", code: "stretch_too_long" }]);
  }
  const personIds = [...new Set(data.personIds)];
  await assertMembers(db, ctx, "installation", personIds);
  const { project } = await getProject(db, ctx, { id: data.projectId });
  if (project.status !== "active") throw new Conflict("project_not_active");
  const rows = personIds.map((personId, i) => ({
    id: newId(new Date(at.getTime() + i)),
    team: "installation",
    personId,
    startOn: data.startOn,
    endOn: data.endOn,
    projectId: project.id,
    status: "planned",
    note: data.note,
    createdBy: by,
    createdAt: at,
    updatedBy: by,
    updatedAt: at,
  }));
  await mapEntryConflicts(() =>
    inTransaction(db, async (tx) => {
      await insertEntries(tx, rows);
      for (const row of rows) {
        await createRosterTask(
          tx,
          ctx,
          {
            assigneeId: row.personId,
            title: `${project.number} · ${project.title}`.slice(0, 200),
            description: data.note,
            entryId: row.id,
            dueOn: data.startOn,
            projectId: project.id,
          },
          deps,
        );
        await recordAudit(tx, ctx, {
          action: "roster.crew.assign",
          entityType: "roster_entry",
          entityId: row.id,
          before: null,
          after: {
            personId: row.personId,
            projectId: project.id,
            startOn: data.startOn,
            endOn: data.endOn,
          },
        });
      }
    }),
  );
  return { ids: rows.map((r) => r.id) };
}

/** Cancels a planned entry (with a reason) and the task it gave. A visited day stays. */
export async function cancelEntry(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof cancelEntrySchema>,
  deps: Deps = {},
): Promise<void> {
  if (!can(ctx, RIGHTS.maintenance.manage)) authorize(ctx, RIGHTS.installation.manage);
  const data = cancelEntrySchema.parse(input);
  const at = clock(deps);
  await inTransaction(db, async (tx) => {
    const old = await selectEntry(tx, data.id, { lock: true });
    if (!old) throw new NotFound();
    const manage = RIGHTS[old.team as Team].manage;
    authorize(ctx, manage);
    const by = actingUser(ctx, manage);
    if (old.status !== "planned") throw new Conflict("entry_closed");
    if (old.version !== data.version) throw new Conflict("stale_entry");
    await updateEntryRow(tx, old.id, { status: "cancelled", cancelReason: data.reason }, by, at);
    await closeRosterTasks(tx, ctx, { entryIds: [old.id], status: "cancelled" }, deps);
    await recordAudit(tx, ctx, {
      action: "roster.entry.cancel",
      entityType: "roster_entry",
      entityId: old.id,
      before: { status: old.status },
      after: { status: "cancelled", reason: data.reason },
    });
  });
}

export type VisitOutcome =
  "visited" | "planned_visited" | "already_visited" | "not_member" | "out_of_window";

/** A recorded visit closes a plan from up to a week before it, or a day after. */
const PLAN_MATCH_BEFORE_DAYS = 7;
const PLAN_MATCH_AFTER_DAYS = 1;
/** Visits back-dated further, or dated ahead of the clock, leave the roster alone. */
const VISIT_MAX_AGE_DAYS = 14;
const VISIT_MAX_AHEAD_MS = 60 * 60 * 1000;

async function markPlannedVisited(
  tx: DbExecutor,
  ctx: ActorContext,
  live: EntryRow,
  visit: { entryId: string; visitedAt: Date },
  by: string,
  at: Date,
  deps: Deps,
): Promise<"planned_visited"> {
  await updateEntryRow(
    tx,
    live.id,
    { status: "visited", visitRef: visit.entryId, visitedAt: visit.visitedAt },
    by,
    at,
  );
  await closeRosterTasks(tx, ctx, { entryIds: [live.id], status: "done" }, deps);
  await recordAudit(tx, ctx, {
    action: "roster.visit.visited",
    entityType: "roster_entry",
    entityId: live.id,
    before: { status: "planned", day: live.startOn },
    after: { status: "visited", visitRef: visit.entryId },
  });
  return "planned_visited";
}

/**
 * Worker (`roster.visit-recorded` on servicing.visit.recorded.v1), acting for
 * the author: a team member's visit marks their plan for that lift Visited.
 * The plan closest to the visit day, from a week before to a day after, is
 * marked Visited and its task done; without one, a Visited entry is added on
 * the visit day. Someone outside the maintenance team (an office reviewer
 * confirming a Telegram report) gets no entry, and nor does a visit dated
 * ahead of the clock or more than two weeks back.
 */
export async function recordVisit(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof visitRecordedSchema>,
  deps: Deps = {},
): Promise<VisitOutcome> {
  const member = RIGHTS.maintenance.member;
  authorize(ctx, member);
  const data = visitRecordedSchema.parse(input);
  const by = actingUser(ctx, member);
  if (by !== data.authorId) throw new Forbidden(member);
  const team = await listTeamMembers(db, ctx, { team: "maintenance" });
  if (!team.some((p) => p.id === by)) return "not_member";
  const at = clock(deps);
  const visitedAt = new Date(data.occurredAt);
  const day = todayInChisinau(visitedAt);
  const tooOld = day < addDays(todayInChisinau(at), -VISIT_MAX_AGE_DAYS);
  if (tooOld || visitedAt.getTime() > at.getTime() + VISIT_MAX_AHEAD_MS) return "out_of_window";
  const visit = { entryId: data.entryId, visitedAt };
  return inTransaction(db, async (tx) => {
    const live = await selectLiveVisit(tx, by, data.elevatorId, day);
    if (live?.status === "visited") return "already_visited";
    const planned =
      live ??
      (await selectPlannedVisitNear(tx, {
        personId: by,
        elevatorId: data.elevatorId,
        day,
        from: addDays(day, -PLAN_MATCH_BEFORE_DAYS),
        to: addDays(day, PLAN_MATCH_AFTER_DAYS),
      }));
    if (planned) return markPlannedVisited(tx, ctx, planned, visit, by, at, deps);
    const id = newId(at);
    const added = await insertVisitedEntry(tx, {
      id,
      team: "maintenance",
      personId: by,
      startOn: day,
      endOn: day,
      elevatorId: data.elevatorId,
      status: "visited",
      visitRef: data.entryId,
      visitedAt,
      createdBy: by,
      createdAt: at,
      updatedBy: by,
      updatedAt: at,
    });
    if (!added) {
      // A plan for that day was saved between the lookup and the insert.
      const raced = await selectLiveVisit(tx, by, data.elevatorId, day);
      if (raced?.status === "planned")
        return markPlannedVisited(tx, ctx, raced, visit, by, at, deps);
      return "already_visited";
    }
    await recordAudit(tx, ctx, {
      action: "roster.visit.visited",
      entityType: "roster_entry",
      entityId: id,
      before: null,
      after: { status: "visited", elevatorId: data.elevatorId, day, visitRef: data.entryId },
    });
    return "visited";
  });
}

/**
 * Port helper for projects' crew gate (wired in composition; no actor, like
 * the other port helpers): whether the project has a live installer entry
 * whose stretch has not ended yet.
 */
export async function hasCrew(db: DbExecutor, projectId: string, now: Date): Promise<boolean> {
  return (await selectCrew(db, [projectId], todayInChisinau(now))).length > 0;
}
