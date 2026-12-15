/** Task states and origins (ADR-076). A task is open until its person marks it done, or it is cancelled. */
export const TASK_STATUSES = ["open", "done", "cancelled"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/**
 * Where a task was given: the CRM form, an @mention in a Telegram group, or a
 * roster assignment (a visit or an installation crew, ADR-081).
 */
export const TASK_SOURCES = ["crm", "telegram", "roster"] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

export const MAX_TITLE = 200;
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
