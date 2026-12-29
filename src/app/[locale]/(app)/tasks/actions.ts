"use server";

import { z } from "zod";

import { listStaff, runAction } from "@/modules/identity";
import { getProject, listProjects } from "@/modules/projects";
import {
  describeClients,
  describeElevators,
  listClients,
  matchElevators,
} from "@/modules/register";
import {
  answerMeeting,
  answerMeetingSchema,
  cancelMeeting,
  cancelMeetingSchema,
  createMeeting,
  createMeetingSchema,
  findBusy,
  findBusySchema,
  getMeeting,
  listCalendar,
  listCalendarSchema,
  meetingIdSchema,
  moveMeeting,
  moveMeetingSchema,
  rescheduleTask,
  rescheduleTaskSchema,
  setMeetingReminders,
  setMeetingRemindersSchema,
  updateMeeting,
  updateMeetingSchema,
  addTaskNote,
  addTaskNoteSchema,
  createTask,
  createTaskSchema,
  listTaskNotes,
  setTaskReminder,
  setTaskReminderSchema,
  setTaskStatus,
  setTaskStatusFormSchema,
  stopTaskReminder,
  getTask,
  stopTaskReminderSchema,
  taskIdSchema,
  type TaskTargetHit,
  updateTask,
  updateTaskSchema,
} from "@/modules/tasks";
import { type ActorContext, authorize, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { takeSearch } from "@/platform/http/rate-limit";
import { Forbidden, NotFound, RateLimited } from "@/platform/problem";

/* Server actions for the Tasks page (ADR-076); each service authorizes again. */

const TASKS = { revalidate: ["/[locale]/tasks"] } as const;

/**
 * The lift or project a task form links must be one the giver may read
 * (register.read or projects.read; their services authorize and 404 the rest).
 */
async function assertTarget(
  ctx: ActorContext,
  i: { elevatorId?: string | null; projectId?: string | null; clientId?: string | null },
): Promise<void> {
  authorize(ctx, "tasks.work");
  const db = getDb();
  if (i.elevatorId) {
    const found = await describeElevators(db, ctx, { ids: [i.elevatorId] });
    if (found.length === 0) throw new NotFound();
  }
  if (i.projectId) await getProject(db, ctx, { id: i.projectId });
  if (i.clientId) {
    const found = await describeClients(db, ctx, { ids: [i.clientId] });
    if (found.length === 0) throw new NotFound();
  }
}

export async function createTaskAction(raw: unknown) {
  return runAction(
    raw,
    createTaskSchema,
    async (ctx, i, tx) => {
      await assertTarget(ctx, i);
      return createTask(tx ?? getDb(), ctx, i);
    },
    {
      ...TASKS,
      name: "tasks.createTask",
      idempotency: { scope: "tasks.createTask" },
    },
  );
}

/**
 * An edit that changes the link: the task must be visible (getTask, 404),
 * the current link readable (a link the reader can't see is not theirs to
 * drop), and only a new target is checked, so an archived one never blocks
 * a title edit.
 */
async function assertRelink(
  ctx: ActorContext,
  i: { id: string; elevatorId?: string | null; projectId?: string | null },
): Promise<void> {
  if (i.elevatorId === undefined && i.projectId === undefined) return;
  const old = await getTask(getDb(), ctx, { id: i.id });
  const elevatorId = i.elevatorId ?? null;
  const projectId = i.projectId ?? null;
  if (old.elevatorId === elevatorId && old.projectId === projectId) return;
  if (old.elevatorId && !can(ctx, "register.read")) throw new Forbidden("register.read");
  if (old.projectId && !can(ctx, "projects.read")) throw new Forbidden("projects.read");
  await assertTarget(ctx, {
    elevatorId: elevatorId !== old.elevatorId ? elevatorId : null,
    projectId: projectId !== old.projectId ? projectId : null,
  });
}

export async function updateTaskAction(raw: unknown) {
  return runAction(
    raw,
    updateTaskSchema,
    async (ctx, i) => {
      await assertRelink(ctx, i);
      await updateTask(getDb(), ctx, i);
    },
    { ...TASKS, name: "tasks.updateTask" },
  );
}

const targetSearchSchema = z.object({ q: z.string().trim().min(2).max(100) });

/**
 * The "Elevator or Project" search of the task forms (Max 2026-12-19): up to
 * eight elevators (code, address, client) and five projects (number, title),
 * each only for a reader with the right to see them.
 */
export async function searchTaskTargetsAction(raw: unknown) {
  return runAction(
    raw,
    targetSearchSchema,
    async (ctx, { q }): Promise<TaskTargetHit[]> => {
      authorize(ctx, "tasks.work");
      // A typeahead: held to the global search's own limit (30 a minute).
      const wait = takeSearch(ctx);
      if (wait > 0) throw new RateLimited(wait);
      const db = getDb();
      const [lifts, projects] = await Promise.all([
        can(ctx, "register.read") ? matchElevators(db, ctx, { q, limit: 8 }) : [],
        can(ctx, "projects.read") ? listProjects(db, ctx, { q, limit: 5 }) : [],
      ]);
      return [
        ...lifts.map((l) => ({
          kind: "elevator" as const,
          id: l.id,
          label: `${l.internalCode} · ${l.label}`,
          hint: l.clientName,
        })),
        ...projects.map((p) => ({
          kind: "project" as const,
          id: p.id,
          label: `${p.number} · ${p.title}`,
          hint: null,
        })),
      ];
    },
    { name: "tasks.searchTargets" },
  );
}

export async function setTaskStatusAction(raw: unknown) {
  return runAction(
    raw,
    setTaskStatusFormSchema,
    async (ctx, i) => {
      await setTaskStatus(getDb(), ctx, i);
    },
    { ...TASKS, name: "tasks.setTaskStatus" },
  );
}

export async function addTaskNoteAction(raw: unknown) {
  return runAction(raw, addTaskNoteSchema, (ctx, i) => addTaskNote(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.addTaskNote",
  });
}

/** The notes of one task for its drawer, with their authors' names (read only). */
export async function loadTaskNotesAction(raw: unknown) {
  return runAction(
    raw,
    taskIdSchema,
    async (ctx, i) => {
      const db = getDb();
      const [notes, staff] = await Promise.all([
        listTaskNotes(db, ctx, i),
        listStaff(db, ctx, { permission: "tasks.work" }),
      ]);
      const names = new Map(staff.map((s) => [s.id, s.name]));
      return notes.map((n) => ({
        id: n.id,
        body: n.body,
        author: names.get(n.createdBy) ?? "—",
        createdAt: n.createdAt.toISOString(),
      }));
    },
    { name: "tasks.loadTaskNotes" },
  );
}

export async function setTaskReminderAction(raw: unknown) {
  return runAction(
    raw,
    setTaskReminderSchema,
    async (ctx, i) => {
      await setTaskReminder(getDb(), ctx, i);
    },
    { ...TASKS, name: "tasks.setTaskReminder" },
  );
}

export async function stopTaskReminderAction(raw: unknown) {
  return runAction(raw, stopTaskReminderSchema, (ctx, i) => stopTaskReminder(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.stopTaskReminder",
  });
}

/* ---- The calendar (ADR-099) ---- */

const iso = (d: Date) => d.toISOString();

/** The reader's tasks and meetings in a range, and the picked colleagues' busy time. */
export async function listCalendarAction(raw: unknown) {
  return runAction(
    raw,
    listCalendarSchema,
    async (ctx, i) =>
      (await listCalendar(getDb(), ctx, i)).map((item) =>
        item.kind === "task"
          ? { ...item, start: item.start && iso(item.start), end: item.end && iso(item.end) }
          : { ...item, start: iso(item.start), end: iso(item.end) },
      ),
    { name: "tasks.listCalendar" },
  );
}

export async function rescheduleTaskAction(raw: unknown) {
  return runAction(raw, rescheduleTaskSchema, (ctx, i) => rescheduleTask(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.rescheduleTask",
  });
}

/**
 * A meeting for its drawer, with what it is about named in the reader's own
 * rights (a link they can't read shows as nothing).
 */
export async function getMeetingAction(raw: unknown) {
  return runAction(
    raw,
    meetingIdSchema,
    async (ctx, i) => {
      const db = getDb();
      const m = await getMeeting(db, ctx, i);
      return {
        ...m,
        startsAt: iso(m.startsAt),
        endsAt: iso(m.endsAt),
        about: await aboutOf(ctx, m),
      };
    },
    { name: "tasks.getMeeting" },
  );
}

export interface MeetingAbout {
  kind: "elevator" | "project" | "client";
  id: string;
  label: string;
  href: string;
}

async function aboutOf(
  ctx: ActorContext,
  m: { elevatorId: string | null; projectId: string | null; clientId: string | null },
): Promise<MeetingAbout | null> {
  const db = getDb();
  if (m.elevatorId && can(ctx, "register.read")) {
    const [lift] = await describeElevators(db, ctx, { ids: [m.elevatorId] });
    if (lift) {
      return {
        kind: "elevator",
        id: lift.id,
        label: `${lift.internalCode} · ${lift.address}`,
        href: `/register/elevators/${lift.id}`,
      };
    }
  }
  if (m.projectId && can(ctx, "projects.read")) {
    const found = await getProject(db, ctx, { id: m.projectId }).catch(() => null);
    if (found) {
      return {
        kind: "project",
        id: m.projectId,
        label: `${found.project.number} · ${found.project.title}`,
        href: `/projects/${m.projectId}`,
      };
    }
  }
  if (m.clientId && can(ctx, "register.read")) {
    const [client] = await describeClients(db, ctx, { ids: [m.clientId] });
    if (client) {
      return {
        kind: "client",
        id: client.id,
        label: client.name,
        href: `/register/clients/${client.id}`,
      };
    }
  }
  return null;
}

export async function createMeetingAction(raw: unknown) {
  return runAction(
    raw,
    createMeetingSchema,
    async (ctx, i) => {
      await assertTarget(ctx, i);
      return createMeeting(getDb(), ctx, i);
    },
    { ...TASKS, name: "tasks.createMeeting", idempotency: { scope: "tasks.createMeeting" } },
  );
}

export async function updateMeetingAction(raw: unknown) {
  return runAction(
    raw,
    updateMeetingSchema,
    async (ctx, i) => {
      const old = await getMeeting(getDb(), ctx, { id: i.id });
      // Only a new link is checked: one the reader can't see stays as it was.
      await assertTarget(ctx, {
        elevatorId: i.elevatorId !== old.elevatorId ? i.elevatorId : null,
        projectId: i.projectId !== old.projectId ? i.projectId : null,
        clientId: i.clientId !== old.clientId ? i.clientId : null,
      });
      return updateMeeting(getDb(), ctx, i);
    },
    { ...TASKS, name: "tasks.updateMeeting" },
  );
}

export async function moveMeetingAction(raw: unknown) {
  return runAction(raw, moveMeetingSchema, (ctx, i) => moveMeeting(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.moveMeeting",
  });
}

export async function cancelMeetingAction(raw: unknown) {
  return runAction(raw, cancelMeetingSchema, (ctx, i) => cancelMeeting(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.cancelMeeting",
  });
}

export async function answerMeetingAction(raw: unknown) {
  return runAction(raw, answerMeetingSchema, (ctx, i) => answerMeeting(getDb(), ctx, i), {
    ...TASKS,
    name: "tasks.answerMeeting",
  });
}

export async function setMeetingRemindersAction(raw: unknown) {
  return runAction(
    raw,
    setMeetingRemindersSchema,
    (ctx, i) => setMeetingReminders(getDb(), ctx, i),
    { ...TASKS, name: "tasks.setMeetingReminders" },
  );
}

/** The meeting form's warning: who of the picked people is busy then (who and when only). */
export async function findBusyAction(raw: unknown) {
  return runAction(
    raw,
    findBusySchema,
    async (ctx, i) =>
      (await findBusy(getDb(), ctx, i)).map((b) => ({
        ...b,
        start: iso(b.start),
        end: iso(b.end),
      })),
    { name: "tasks.findBusy" },
  );
}

/** The meeting form's "About" search: elevators, projects and clients the reader may see. */
export async function searchMeetingTargetsAction(raw: unknown) {
  return runAction(
    raw,
    targetSearchSchema,
    async (ctx, { q }): Promise<TaskTargetHit[]> => {
      authorize(ctx, "tasks.work");
      const wait = takeSearch(ctx);
      if (wait > 0) throw new RateLimited(wait);
      const db = getDb();
      const [lifts, projects, clients] = await Promise.all([
        can(ctx, "register.read") ? matchElevators(db, ctx, { q, limit: 6 }) : [],
        can(ctx, "projects.read") ? listProjects(db, ctx, { q, limit: 4 }) : [],
        can(ctx, "register.read") ? listClients(db, ctx, { q, limit: 4 }).then((p) => p.items) : [],
      ]);
      return [
        ...lifts.map((l) => ({
          kind: "elevator" as const,
          id: l.id,
          label: `${l.internalCode} · ${l.label}`,
          hint: l.clientName,
        })),
        ...projects.map((p) => ({
          kind: "project" as const,
          id: p.id,
          label: `${p.number} · ${p.title}`,
          hint: null,
        })),
        ...clients.map((c) => ({
          kind: "client" as const,
          id: c.id,
          label: c.shortName ?? c.legalName,
          hint: null,
        })),
      ];
    },
    { name: "tasks.searchMeetingTargets" },
  );
}
