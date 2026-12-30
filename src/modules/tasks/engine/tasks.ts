/** Task states and origins (ADR-076). A task is open until its person marks it done, or it is cancelled. */
export const TASK_STATUSES = ["open", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/**
 * Where a task was given: the CRM form, an @mention in a Telegram group, or a
 * roster assignment (a visit or an installation crew, ADR-081).
 */
export const TASK_SOURCES = ["crm", "telegram", "roster", "purchase", "query"] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

/** Urgent first, then Important, then Standard (CRM revision 2 PR F, ADR-083). */
export const TASK_PRIORITIES = ["urgent", "important", "standard"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const MAX_TITLE = 200;
export const MAX_NOTE = 2000;
/** A reminder repeats every 1 hour to 30 days. */
export const MAX_REMIND_HOURS = 720;
/** Reminders reach people between 08:00 and 20:00 Chisinau (Max 2026-12-15). */
export const REMIND_FROM_HOUR = 8;
export const REMIND_UNTIL_HOUR = 20;
export const MAX_DESCRIPTION = 5000;

/** A one-line title from free text: spaces folded, cut at a word near MAX_TITLE. */
export function titleFrom(text: string, fallback: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  if (!one) return fallback.slice(0, MAX_TITLE);
  if (one.length <= MAX_TITLE) return one;
  const cut = one.slice(0, MAX_TITLE - 1);
  const space = cut.lastIndexOf(" ");
  return `${space > MAX_TITLE / 2 ? cut.slice(0, space) : cut}…`;
}

/** Sorts open work first, then by priority, then the nearest due date (none last), then newest. */
export function compareTasks(
  a: { open: boolean; priority: TaskPriority; dueOn: string | null; createdAt: string },
  b: { open: boolean; priority: TaskPriority; dueOn: string | null; createdAt: string },
): number {
  if (a.open !== b.open) return a.open ? -1 : 1;
  const p = TASK_PRIORITIES.indexOf(a.priority) - TASK_PRIORITIES.indexOf(b.priority);
  if (p !== 0) return p;
  if (a.dueOn !== b.dueOn) {
    if (a.dueOn === null) return 1;
    if (b.dueOn === null) return -1;
    return a.dueOn < b.dueOn ? -1 : 1;
  }
  return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
}

/** For the start page: what is due by `today` first, oldest first, then as `compareTasks`. */
export function comparePressing(today: string) {
  const pressing = (t: { dueOn: string | null }) => t.dueOn !== null && t.dueOn <= today;
  return (a: Parameters<typeof compareTasks>[0], b: Parameters<typeof compareTasks>[0]): number => {
    if (pressing(a) !== pressing(b)) return pressing(a) ? -1 : 1;
    if (pressing(a) && a.dueOn !== b.dueOn) return a.dueOn! < b.dueOn! ? -1 : 1;
    return compareTasks(a, b);
  };
}

/** An open task past its due day (Chisinau `today`). */
export function isOverdue(t: { status: string; dueOn: string | null }, today: string): boolean {
  return t.status === "open" && t.dueOn !== null && t.dueOn < today;
}

/**
 * When a reminder next fires: `every` hours after `from`, moved into the
 * 08:00 to 20:00 window. `hourOf` gives the Chisinau hour of a moment and
 * `startOfNextWindow` the next 08:00 Chisinau after it (passed in: the engine
 * has no time zone data).
 */
export function nextReminderAt(
  from: Date,
  everyHours: number,
  window: { hourOf: (d: Date) => number; nextWindowStart: (d: Date) => Date },
): Date {
  const next = new Date(from.getTime() + everyHours * 3_600_000);
  const hour = window.hourOf(next);
  if (hour >= REMIND_FROM_HOUR && hour < REMIND_UNTIL_HOUR) return next;
  return window.nextWindowStart(next);
}
