import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { demoIdno } from "../../scripts/seed/demo-register";
import { crewPolicy } from "../../src/composition";
import { roleDefaults, syncCatalog } from "../../src/modules/identity";
import { advanceStage, createFakePrepayment, createProject } from "../../src/modules/projects";
import { createBuilding, createClient, createElevator } from "../../src/modules/register";
import {
  assignCrew,
  assignVisit,
  cancelEntry,
  getRosterWeek,
  listMyDay,
} from "../../src/modules/roster";
import { addServiceLogEntry } from "../../src/modules/servicing";
import { listTasks } from "../../src/modules/tasks";
import {
  type BuiltinRole,
  PERMISSION_CODES,
  type PermissionCode,
  type UserActor,
} from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { visitRecordedHandler } from "../../src/worker/handlers/roster";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * CRM revision 2 PR C (ADR-081): the maintenance and installation rosters.
 * A visit recorded in the CRM marks the author's day Visited (within one
 * worker run); an assigned visit is a Planned entry with a task and the bell;
 * installers on a project open the crew gate before Installation.
 */
describeWithDb("rosters", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  let head: UserActor;
  let installHead: UserActor;
  let tech: UserActor;
  let tech2: UserActor;
  let installer: UserActor;
  let office: UserActor;
  let elevatorId: string;
  let clientId: string;
  let buildingId: string;
  const t0 = new Date("2026-12-15T09:00:00Z");
  const deps = { now: () => t0 };

  const actor = (userId: string, role: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role,
    permissions: new Set(perms),
    requestId: newId(),
  });
  const person = async (role: BuiltinRole) =>
    actor(await createUser(db, { role }), role, roleDefaults(role));
  const visitEvents = async (entryId: string) =>
    (
      await db.execute<{ event_id: string; payload: unknown }>(
        sql`SELECT event_id, payload FROM platform.outbox
             WHERE aggregate_id = ${entryId} AND event_type = 'servicing.visit.recorded.v1'`,
      )
    ).rows.map((r) => ({ data: { eventId: r.event_id, payload: r.payload } }));
  const visit = async (who: UserActor, at = "2026-12-15T10:30:00+02:00") => {
    const { id } = await addServiceLogEntry(db, who, {
      elevatorId,
      kind: "maintenance_visit",
      occurredAt: at,
    });
    // The worker runs a minute after the visit is saved.
    const handler = visitRecordedHandler(db, { now: () => new Date(Date.parse(at) + 60_000) });
    const outcomes: string[] = [];
    for (const job of await visitEvents(id)) outcomes.push(await handler(job));
    return outcomes;
  };
  const week = (who: UserActor, team: "maintenance" | "installation" = "maintenance") =>
    getRosterWeek(db, who, { team, week: "2026-12-15" }, deps);

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = actor(await createUser(db, { role: "global_admin" }), "global_admin", PERMISSION_CODES);
    head = await person("servicing");
    installHead = await person("installation_head");
    tech = await person("technician");
    tech2 = await person("technician");
    installer = await person("installation");
    office = await person("accounting");
    ({ id: clientId } = await createClient(db, admin, {
      legalName: "Roster Client SRL",
      legalAddress: "str. Test 1, Chișinău",
      idno: demoIdno(8100),
      documentLocale: "ro",
    }));
    ({ id: buildingId } = await createBuilding(db, admin, {
      clientId,
      type: "residential",
      addressLine: "str. Graficului 3",
    }));
    ({ id: elevatorId } = await createElevator(db, admin, { buildingId }));
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("puts a technician's recorded visit in their roster, once", async () => {
    expect(await visit(tech)).toEqual(["visited"]);
    const shown = await week(head);
    const mine = shown.entries.filter((e) => e.personId === tech.userId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ status: "visited", startOn: "2026-12-15" });
    expect(mine[0]!.target).toMatchObject({ kind: "elevator", id: elevatorId });
    // A second visit that day on the same lift changes nothing.
    expect(await visit(tech, "2026-12-15T15:00:00+02:00")).toEqual(["already_visited"]);
    // Office people outside the team get no entry; the Global Admin is in no team.
    expect(await visit(head)).toEqual(["not_member"]);
    const ids = shown.people.map((p) => p.id);
    expect(ids).toContain(tech.userId);
    expect(ids).not.toContain(admin.userId);
    expect(ids).not.toContain(head.userId);
  });

  it("assigns a visit as a planned entry, a task and a bell; the visit closes both", async () => {
    const { id } = await assignVisit(
      db,
      head,
      { personId: tech2.userId, elevatorId, day: "2026-12-16", note: "Check the doors" },
      deps,
    );
    const [task] = await listTasks(db, tech2, { side: "mine" });
    expect(task).toMatchObject({ source: "roster", sourceRef: id, dueOn: "2026-12-16" });
    const bells = await db.execute<{ template: string }>(
      sql`SELECT template FROM notifications.notification WHERE user_id = ${tech2.userId}`,
    );
    expect(bells.rows.map((r) => r.template)).toContain("tasks.task.assigned");
    // ...and the Telegram bot hears of it (ADR-089): one notice for the assignee.
    const notices = await db.execute<{ payload: Record<string, unknown> }>(
      sql`SELECT payload FROM platform.outbox
           WHERE event_type = 'tasks.task.notice.v1' AND aggregate_id = ${task!.id}`,
    );
    expect(notices.rows.map((r) => r.payload)).toEqual([
      {
        taskId: task!.id,
        userId: tech2.userId,
        title: task!.title,
        dueOn: "2026-12-16",
        kind: "assigned",
        // Who gave it, named in the Telegram message (2026-12-19).
        fromUserId: head.userId,
      },
    ]);
    // The same person, lift and day can't be planned twice.
    await expect(
      assignVisit(db, head, { personId: tech2.userId, elevatorId, day: "2026-12-16" }, deps),
    ).rejects.toMatchObject({ code: "visit_exists" });

    expect(await visit(tech2, "2026-12-16T11:00:00+02:00")).toEqual(["planned_visited"]);
    expect((await week(head)).entries.find((e) => e.id === id)).toMatchObject({
      status: "visited",
    });
    const [done] = await listTasks(db, tech2, { side: "mine", status: "all" });
    expect(done).toMatchObject({ status: "done" });
  });

  it("closes a plan from a visit a day late, near midnight; ignores stale dates", async () => {
    const { id } = await assignVisit(
      db,
      head,
      { personId: tech2.userId, elevatorId, day: "2026-12-17" },
      deps,
    );
    // 00:30 in Chisinau on the 18th is still the 17th in UTC.
    expect(await visit(tech2, "2026-12-18T00:30:00+02:00")).toEqual(["planned_visited"]);
    const shown = (await week(head)).entries.filter((e) => e.personId === tech2.userId);
    expect(shown.find((e) => e.id === id)).toMatchObject({ status: "visited" });
    expect(shown.some((e) => e.startOn === "2026-12-18")).toBe(false);
    // A visit dated a month back leaves the roster alone.
    const { id: logId } = await addServiceLogEntry(db, tech2, {
      elevatorId,
      kind: "maintenance_visit",
      occurredAt: "2026-11-10T10:00:00+02:00",
    });
    const handler = visitRecordedHandler(db, deps);
    const outcomes = [];
    for (const job of await visitEvents(logId)) outcomes.push(await handler(job));
    expect(outcomes).toEqual(["out_of_window"]);
  });

  it("cancels a planned visit and its task; past days and outsiders are refused", async () => {
    const { id } = await assignVisit(
      db,
      head,
      { personId: tech.userId, elevatorId, day: "2026-12-18" },
      deps,
    );
    const shown = (await week(head)).entries.find((e) => e.id === id)!;
    expect(shown.status).toBe("planned");
    await cancelEntry(db, head, { id, version: shown.version, reason: "Client away" }, deps);
    expect((await week(head)).entries.find((e) => e.id === id)).toBeUndefined();
    const tasks = await listTasks(db, tech, { side: "mine", status: "all" });
    expect(tasks.find((t) => t.sourceRef === id)).toMatchObject({ status: "cancelled" });
    await expect(
      cancelEntry(db, head, { id, version: shown.version + 1, reason: "again" }, deps),
    ).rejects.toMatchObject({ code: "entry_closed" });
    await expect(
      assignVisit(db, head, { personId: tech.userId, elevatorId, day: "2026-12-14" }, deps),
    ).rejects.toMatchObject({ code: "day_in_past" });
    await expect(
      assignVisit(db, head, { personId: installer.userId, elevatorId, day: "2026-12-19" }, deps),
    ).rejects.toMatchObject({ code: "not_team_member" });
  });

  it("lets only the right managers assign, and members see only their own row", async () => {
    await expect(
      assignVisit(db, installHead, { personId: tech.userId, elevatorId, day: "2026-12-19" }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      assignVisit(db, tech, { personId: tech.userId, elevatorId, day: "2026-12-19" }, deps),
    ).rejects.toBeInstanceOf(Forbidden);
    const own = await week(tech);
    expect(own.ownOnly).toBe(true);
    expect(own.canManage).toBe(false);
    expect(own.people.map((p) => p.id)).toEqual([tech.userId]);
    expect(own.entries.every((e) => e.personId === tech.userId)).toBe(true);
    await expect(week(tech, "installation")).rejects.toBeInstanceOf(Forbidden);
    await expect(week(office)).rejects.toBeInstanceOf(Forbidden);
    expect((await week(installHead)).canManage).toBe(false);
  });

  it("puts installers on a project and opens the crew gate before Installation", async () => {
    const pm = await person("projects");
    const { id: projectId } = await createProject(
      db,
      pm,
      { title: "Bloc Grafic", clientId, buildingId },
      deps,
    );
    const gate = { ...deps, prepayment: createFakePrepayment(), crew: crewPolicy };
    for (const from of ["configuration", "ordering"] as const) {
      await advanceStage(db, pm, { id: projectId, from }, gate);
    }
    await expect(
      advanceStage(db, pm, { id: projectId, from: "procurement" }, gate),
    ).rejects.toMatchObject({ code: "crew_required" });

    const crew = (personIds: string[]) => ({
      projectId,
      personIds,
      startOn: "2026-12-16",
      endOn: "2026-12-18",
      note: "Montaj cabina",
    });
    await expect(assignCrew(db, head, crew([installer.userId]), deps)).rejects.toBeInstanceOf(
      Forbidden,
    );
    await expect(assignCrew(db, installHead, crew([tech.userId]), deps)).rejects.toMatchObject({
      code: "not_team_member",
    });
    const { ids } = await assignCrew(db, installHead, crew([installer.userId]), deps);
    const [task] = await listTasks(db, installer, { side: "mine" });
    expect(task).toMatchObject({ source: "roster", sourceRef: ids[0], projectId });
    const shown = await week(installHead, "installation");
    expect(shown.canManage).toBe(true);
    expect(shown.entries.find((e) => e.id === ids[0])).toMatchObject({
      status: "planned",
      endOn: "2026-12-18",
      target: { kind: "project", id: projectId },
    });
    // A crew whose stretch has ended no longer opens the gate.
    const later = { ...gate, now: () => new Date("2026-12-19T09:00:00Z") };
    await expect(
      advanceStage(db, pm, { id: projectId, from: "procurement" }, later),
    ).rejects.toMatchObject({ code: "crew_required" });
    await advanceStage(db, pm, { id: projectId, from: "procurement" }, gate);
  });

  it("keeps an entry's person and target, and counts versions (trigger)", async () => {
    const { id } = await assignVisit(
      db,
      head,
      { personId: tech2.userId, elevatorId, day: "2026-12-20" },
      deps,
    );
    await expect(
      db.execute(
        sql`UPDATE roster.entry SET person_id = ${tech.userId}, version = version + 1 WHERE id = ${id}`,
      ),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/keeps its person/) }),
    });
    await expect(
      db.execute(sql`UPDATE roster.entry SET note = 'x' WHERE id = ${id}`),
    ).rejects.toMatchObject({
      cause: expect.objectContaining({ message: expect.stringMatching(/keeps its person/) }),
    });
  });

  it("lists a member's own day for the bot's /myday; outsiders are refused", async () => {
    // tech visited on 2026-12-15 (the first test); a plan for tech on the 21st is not today.
    await assignVisit(db, head, { personId: tech.userId, elevatorId, day: "2026-12-21" }, deps);
    const today = await listMyDay(db, tech, deps);
    expect(today.map((e) => [e.personId, e.startOn, e.status])).toEqual([
      [tech.userId, "2026-12-15", "visited"],
    ]);
    expect(today[0]!.target).toMatchObject({ kind: "elevator", id: elevatorId });
    const on21 = await listMyDay(db, tech, { now: () => new Date("2026-12-21T07:00:00Z") });
    expect(on21.map((e) => e.status)).toEqual(["planned"]);
    // tech2 has nothing on the 15th; the office is in no roster.
    expect(await listMyDay(db, tech2, deps)).toEqual([]);
    await expect(listMyDay(db, office, deps)).rejects.toBeInstanceOf(Forbidden);
  });
});
