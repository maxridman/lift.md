/*
 * Date periods as Postgres dateranges, always "[from, to)" (docs/DATABASE.md
 * section 1). The UI and the services speak in inclusive last days ("valid
 * until 31.12.2026"); the database stores the exclusive upper bound. Pure.
 */
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface Range {
  from: string;
  /** Exclusive; null is open-ended. */
  to: string | null;
}

function toUtc(iso: string): number {
  if (!ISO.test(iso)) throw new Error(`not an ISO date: ${iso}`);
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}

export function addDays(iso: string, days: number): string {
  return new Date(toUtc(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

export function firstOfMonth(iso: string): string {
  toUtc(iso);
  return `${iso.slice(0, 7)}-01`;
}

export function isFirstOfMonth(iso: string): boolean {
  return ISO.test(iso) && iso.endsWith("-01");
}

/** "[from, until + 1 day)"; `until` null means open-ended. */
export function formatRange(from: string, until: string | null): string {
  toUtc(from);
  return `[${from},${until === null ? "" : addDays(until, 1)})`;
}

/** An exclusive-bound range to its text form. */
export function rangeText(range: Range): string {
  return `[${range.from},${range.to ?? ""})`;
}

export function parseRange(text: string): Range {
  const match = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})?\)$/.exec(text);
  if (!match) throw new Error(`unexpected daterange: ${text}`);
  return { from: match[1]!, to: match[2] ?? null };
}

export function toInclusive(range: Range): { from: string; until: string | null } {
  return { from: range.from, until: range.to === null ? null : addDays(range.to, -1) };
}
