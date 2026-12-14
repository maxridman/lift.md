/*
 * The Elevator Board's pure model (ADR-077): each maintained elevator with its
 * state, the month's stopped days and their billing, filtered and grouped
 * Client > Address. No I/O; the page passes register and servicing rows in.
 */
import { type IdleReason, idleReasonKind } from "./reason-kind";
import { IDLE_REASONS } from "./schemas";

export interface BoardElevator {
  id: string;
  code: string;
  entrance: string | null;
  buildingId: string;
  address: string;
  locality: string;
  clientId: string;
  clientName: string;
}

export interface BoardStop {
  id: string;
  elevatorId: string;
  from: string;
  /** Return day (exclusive); null while still stopped. */
  until: string | null;
  reason: string;
  /** Exclude from billing. */
  affectsFee: boolean;
  status: "reported" | "confirmed";
  note?: string | null;
}

export type BoardState = "in_service" | "out_broken" | "out_other";

/** A stop on the month strip, in days of the month (inclusive). */
export interface BoardPeriod {
  stopId: string;
  fromDay: number;
  toDay: number;
  kind: "broken" | "other";
  excluded: boolean;
}

export interface BoardRow extends BoardElevator {
  state: BoardState;
  /** The stop that makes the elevator Out of Service on the reference day. */
  current: BoardStop | null;
  /** The month's stops, earliest first. */
  stops: BoardStop[];
  periods: BoardPeriod[];
  stoppedDays: number;
  /** Confirmed stopped days excluded from billing. */
  excludedDays: number;
  /** A stop of the month waits for the Head of Servicing. */
  unconfirmed: boolean;
}

export interface BoardMonth {
  first: string;
  next: string;
  daysInMonth: number;
  /** Today's day when today is in the month, else null (a past or future month). */
  lastDay: number | null;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function boardMonth(month: string, today: string): BoardMonth {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
  const lastDay = today.startsWith(`${month}-`) ? Number(today.slice(8, 10)) : null;
  return { first: `${month}-01`, next, daysInMonth, lastDay };
}

const isReason = (r: string): r is IdleReason => (IDLE_REASONS as readonly string[]).includes(r);
/** A stored reason's kind; unknown reasons count as "other": only a known breakdown turns red. */
export const stopKind = (reason: string) => (isReason(reason) ? idleReasonKind(reason) : "other");
const kindOf = stopKind;
const dayOf = (iso: string) => Number(iso.slice(8, 10));

function stopsByElevator(stops: readonly BoardStop[]): Map<string, BoardStop[]> {
  const map = new Map<string, BoardStop[]>();
  for (const s of stops) map.set(s.elevatorId, [...(map.get(s.elevatorId) ?? []), s]);
  return map;
}

/**
 * Builds a row per elevator, in the order given. The state is as of today in
 * the current month, or the month's last day for another month.
 */
export function boardRows(
  elevators: readonly BoardElevator[],
  stops: readonly BoardStop[],
  month: BoardMonth,
): BoardRow[] {
  const refDay = month.lastDay ?? month.daysInMonth;
  const ref = `${month.first.slice(0, 8)}${pad(refDay)}`;
  const byElevator = stopsByElevator(stops);
  return elevators.map((e) => {
    const own = [...(byElevator.get(e.id) ?? [])].sort((a, b) => a.from.localeCompare(b.from));
    const current = own.find((s) => s.from <= ref && (s.until === null || s.until > ref)) ?? null;
    const periods: BoardPeriod[] = [];
    let stoppedDays = 0;
    let excludedDays = 0;
    for (const s of own) {
      const fromDay = s.from < month.first ? 1 : dayOf(s.from);
      const lastStopped = s.until === null || s.until >= month.next ? refDay : dayOf(s.until) - 1;
      const toDay = Math.min(lastStopped, refDay);
      if (toDay < fromDay) continue;
      const days = toDay - fromDay + 1;
      stoppedDays += days;
      // Only a confirmed stop leaves billing; a reported one shows striped until confirmed.
      const excluded = s.status === "confirmed" && s.affectsFee;
      if (excluded) excludedDays += days;
      periods.push({ stopId: s.id, fromDay, toDay, kind: kindOf(s.reason), excluded });
    }
    let state: BoardState = "in_service";
    if (current) state = kindOf(current.reason) === "broken" ? "out_broken" : "out_other";
    return {
      ...e,
      state,
      current,
      stops: own,
      periods,
      stoppedDays,
      excludedDays,
      unconfirmed: own.some((s) => s.status === "reported"),
    };
  });
}

export type BoardFilterState = BoardState | "to_confirm";

/** Filters by state (or "to confirm"), search words over code, address and client, and locality. */
export function filterBoard(
  rows: readonly BoardRow[],
  filter: { state?: BoardFilterState | null; q?: string | null; locality?: string | null },
): BoardRow[] {
  const words = (filter.q ?? "").toLocaleLowerCase("ro").split(/\s+/).filter(Boolean);
  return rows.filter((r) => {
    if (filter.state === "to_confirm" && !r.unconfirmed) return false;
    if (filter.state && filter.state !== "to_confirm" && r.state !== filter.state) return false;
    if (filter.locality && r.locality !== filter.locality) return false;
    const text = `${r.code} ${r.address} ${r.locality} ${r.clientName}`.toLocaleLowerCase("ro");
    return words.every((w) => text.includes(w));
  });
}

export interface BoardBuilding {
  id: string;
  address: string;
  locality: string;
  rows: BoardRow[];
}

export interface BoardGroup {
  id: string;
  title: string;
  /** The client's name when grouped by address. */
  subtitle: string | null;
  buildings: BoardBuilding[];
}

const byText = (a: string, b: string) => a.localeCompare(b, "ro");

function buildingsOf(rows: readonly BoardRow[]): BoardBuilding[] {
  const map = new Map<string, BoardRow[]>();
  for (const r of rows) map.set(r.buildingId, [...(map.get(r.buildingId) ?? []), r]);
  return [...map.entries()]
    .map(([id, list]) => ({
      id,
      address: list[0]!.address,
      locality: list[0]!.locality,
      rows: [...list].sort((x, y) => byText(x.code, y.code)),
    }))
    .sort((x, y) => byText(x.address, y.address));
}

/** Client > Address (by client name), or one group per building (by address). */
export function groupBoard(rows: readonly BoardRow[], by: "client" | "address"): BoardGroup[] {
  if (by === "address") {
    return buildingsOf(rows).map((b) => ({
      id: b.id,
      title: b.address,
      subtitle: b.rows[0]?.clientName ?? null,
      buildings: [b],
    }));
  }
  const clients = new Map<string, BoardRow[]>();
  for (const r of rows) clients.set(r.clientId, [...(clients.get(r.clientId) ?? []), r]);
  return [...clients.entries()]
    .map(([id, list]) => ({
      id,
      title: list[0]!.clientName,
      subtitle: null,
      buildings: buildingsOf(list),
    }))
    .sort((a, b) => byText(a.title, b.title));
}
