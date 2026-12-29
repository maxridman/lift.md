import { addDays, lastDayOfMonth } from "@/platform/dates";
import { parseMoney } from "@/platform/money";

import type { ActEditInput } from "./act-edits";
import type { ActState, ActStop, ActUnit } from "./act-view";

/**
 * How the grid of acts turns what is typed into edits (ADR-114). Pure: a cell
 * always shows the act with its edits on top, and typing the old value back
 * drops the edit.
 */
type EditOf<K extends ActEditInput["kind"]> = Extract<ActEditInput, { kind: K }>;
export type FeeScope = EditOf<"fee">["scope"];

export interface EditableAct extends ActState {
  netBani: string;
}
export interface ActLine {
  contractUnitId: string;
  netBani: string;
}

const editsOf = <K extends ActEditInput["kind"]>(edits: readonly ActEditInput[], kind: K) =>
  edits.filter((e): e is EditOf<K> => e.kind === kind);

/** What a unit's price cell held before any edit: a month's price, or a quarter's amount. */
export const currentPrice = (unit: ActUnit) =>
  unit.quarterBani ?? unit.overrideBani ?? unit.feeBani;

export interface UnitRow {
  unit: ActUnit;
  priceBani: string;
  fee: EditOf<"fee"> | undefined;
  removed: EditOf<"unit_remove"> | undefined;
  type: ActUnit["buildingType"];
  typeEdited: boolean;
  /** Confirmed stops still there, those being taken off, and new ones. */
  stops: ActStop[];
  stopsRemoved: ActStop[];
  stopsAdded: EditOf<"stop_add">[];
}

/** One act with its edits, as the grid shows it. */
export interface ActGridRow {
  number: string;
  numberEdited: boolean;
  units: UnitRow[];
  added: EditOf<"unit_add">[];
  /** Elevators the act ends up with. */
  elevators: number;
  elevatorsBefore: number;
  /** Null when its buildings differ. */
  type: ActUnit["buildingType"] | null;
  typeEdited: boolean;
  /** Set when the act is to be deleted. */
  deletion: EditOf<"act_delete"> | undefined;
}

export function gridRow(act: ActState, edits: readonly ActEditInput[]): ActGridRow {
  const number = editsOf(edits, "number")[0];
  const types = new Map(editsOf(edits, "building_type").map((e) => [e.buildingId, e.type]));
  const fees = new Map(editsOf(edits, "fee").map((e) => [e.contractUnitId, e]));
  const removals = new Map(editsOf(edits, "unit_remove").map((e) => [e.contractUnitId, e]));
  const offStops = new Set(editsOf(edits, "stop_remove").map((e) => e.idlePeriodId));
  const units = act.units.map((unit): UnitRow => {
    const stops = act.stops.filter((s) => s.elevatorId === unit.elevatorId);
    const fee = fees.get(unit.contractUnitId);
    const type = types.get(unit.buildingId);
    return {
      unit,
      priceBani: fee?.amountBani ?? currentPrice(unit),
      fee,
      removed: removals.get(unit.contractUnitId),
      type: type ?? unit.buildingType,
      typeEdited: type !== undefined,
      stops: stops.filter((s) => !offStops.has(s.id)),
      stopsRemoved: stops.filter((s) => offStops.has(s.id)),
      stopsAdded: editsOf(edits, "stop_add").filter((e) => e.elevatorId === unit.elevatorId),
    };
  });
  const added = editsOf(edits, "unit_add");
  const kinds = new Set(units.map((u) => u.type));
  const deletion = editsOf(edits, "act_delete")[0];
  return {
    number: number?.number ?? act.number,
    numberEdited: number !== undefined,
    units,
    added,
    elevators: deletion ? 0 : units.filter((u) => !u.removed).length + added.length,
    elevatorsBefore: units.length,
    type: kinds.size === 1 ? [...kinds][0]! : null,
    typeEdited: units.some((u) => u.typeEdited),
    deletion,
  };
}

/** Deletes the whole act; its other edits go, as nothing would be left of them. */
export const deleteAct = (reason: string, newId: () => string): ActEditInput[] => [
  { id: newId(), kind: "act_delete", reason },
];

const without = (edits: readonly ActEditInput[], drop: (e: ActEditInput) => boolean) =>
  edits.filter((e) => !drop(e));

export function setNumber(
  act: ActState,
  edits: readonly ActEditInput[],
  number: string,
  newId: () => string,
): ActEditInput[] {
  const old = editsOf(edits, "number")[0];
  const rest = without(edits, (e) => e.kind === "number");
  const text = number.trim();
  if (text === "" || text === act.number) return rest;
  return [...rest, { id: old?.id ?? newId(), kind: "number", number: text }];
}

/** Sets a unit's price; null, or the price it has already, drops the edit. */
export function setPrice(
  act: ActState,
  edits: readonly ActEditInput[],
  contractUnitId: string,
  amountBani: string | null,
  newId: () => string,
  scope?: FeeScope,
): ActEditInput[] {
  const unit = act.units.find((u) => u.contractUnitId === contractUnitId);
  const old = editsOf(edits, "fee").find((e) => e.contractUnitId === contractUnitId);
  const rest = without(edits, (e) => e.kind === "fee" && e.contractUnitId === contractUnitId);
  // A price of an elevator that leaves the act would change nothing.
  const leaves = edits.some((e) => e.kind === "unit_remove" && e.contractUnitId === contractUnitId);
  if (!unit || leaves || amountBani === null) return rest;
  // An amount set by hand for this act stays one: it never becomes the contract's price unasked.
  const usual: FeeScope = unit.overrideBani === null ? "onward" : "month";
  const next = act.quarterly ? "month" : (scope ?? old?.scope ?? usual);
  if (amountBani === currentPrice(unit)) return rest;
  return [
    ...rest,
    { id: old?.id ?? newId(), kind: "fee", contractUnitId, scope: next, amountBani },
  ];
}

export function setType(
  act: ActState,
  edits: readonly ActEditInput[],
  type: ActUnit["buildingType"],
  newId: () => string,
  buildingId?: string,
): ActEditInput[] {
  const buildings = new Map(act.units.map((u) => [u.buildingId, u.buildingType]));
  const targets = [...buildings].filter(([id]) => buildingId === undefined || id === buildingId);
  const ids = new Set(targets.map(([id]) => id));
  return [
    ...without(edits, (e) => e.kind === "building_type" && ids.has(e.buildingId)),
    ...targets
      .filter(([, current]) => current !== type)
      .map(([id]) => ({ id: newId(), kind: "building_type" as const, buildingId: id, type })),
  ];
}

/** Takes an elevator off the act from the day after `lastDay`; its other edits go with it. */
export function removeUnit(
  act: ActState,
  edits: readonly ActEditInput[],
  contractUnitId: string,
  lastDay: string,
  newId: () => string,
): ActEditInput[] {
  const unit = act.units.find((u) => u.contractUnitId === contractUnitId);
  if (!unit) return [...edits];
  const rest = without(
    edits,
    (e) =>
      ((e.kind === "fee" || e.kind === "unit_remove") && e.contractUnitId === contractUnitId) ||
      (e.kind === "stop_add" && e.elevatorId === unit.elevatorId),
  );
  return [...rest, { id: newId(), kind: "unit_remove", contractUnitId, lastDay }];
}

export const dropEdit = (edits: readonly ActEditInput[], id: string): ActEditInput[] =>
  without(edits, (e) => e.id === id);

export const lastDayBefore = (month: string) => addDays(`${month}-01`, -1);

const DAY_MS = 86_400_000;
const DAY = /^(\d{1,2})(?:\.(\d{1,2}))?$/;

/** "12", "12-16" or "28.11-3.12" in the act's month, both days included; null when unreadable. */
export function parseStopDays(
  text: string,
  month: string,
): { from: string; lastDay: string } | null {
  const parts = text
    .trim()
    .split(/\s*[-–—]\s*/)
    .map((p) => DAY.exec(p));
  if (parts.length > 2 || parts.some((p) => p === null)) return null;
  const [year, actMonth] = month.split("-").map(Number) as [number, number];
  const iso = (match: RegExpExecArray): string | null => {
    const m = match[2] === undefined ? actMonth : Number(match[2]);
    if (m < 1 || m > 12) return null;
    // November typed on a January act means last year's.
    const y = m > actMonth ? year - 1 : year;
    const ym = `${y}-${String(m).padStart(2, "0")}`;
    const day = `${ym}-${match[1]!.padStart(2, "0")}`;
    return day >= `${ym}-01` && day <= lastDayOfMonth(ym) ? day : null;
  };
  const from = iso(parts[0]!);
  const lastDay = iso(parts.at(-1)!);
  return from && lastDay && from <= lastDay ? { from, lastDay } : null;
}

const shortDay = (day: string, month: string) => {
  if (day.startsWith(month)) return String(Number(day.slice(8)));
  const year = day.slice(0, 4) === month.slice(0, 4) ? "" : `.${day.slice(0, 4)}`;
  return `${Number(day.slice(8))}.${day.slice(5, 7)}${year}`;
};

/** "12–16", with the month and year where they are not the act's; "12–…" while still stopped. */
export function stopLabel(from: string, lastDay: string | null, month: string): string {
  if (from === lastDay) return shortDay(from, month);
  return `${shortDay(from, month)}–${lastDay === null ? "…" : shortDay(lastDay, month)}`;
}

/**
 * The act's stopped days with the edits on top: what the draft counted, plus
 * the days added and less those taken off, inside the act's own period. An
 * elevator that leaves the act counts no more.
 */
export function stoppedDays(
  act: ActState,
  row: ActGridRow,
  counted: readonly { contractUnitId: string; idleDays: number }[],
  month: string,
): number {
  const end = lastDayOfMonth(month);
  // A quarter's act is kept under its last month (ADR-113).
  const start = act.quarterly
    ? `${addDays(addDays(`${month}-01`, -1).slice(0, 8) + "01", -1).slice(0, 8)}01`
    : `${month}-01`;
  const days = (from: string, lastDay: string | null) => {
    const first = from < start ? start : from;
    const last = lastDay === null || lastDay > end ? end : lastDay;
    return last < first ? 0 : (Date.parse(last) - Date.parse(first)) / DAY_MS + 1;
  };
  return row.units
    .filter((u) => !u.removed)
    .reduce(
      (sum, u) =>
        sum +
        (counted.find((l) => l.contractUnitId === u.unit.contractUnitId)?.idleDays ?? 0) +
        u.stopsAdded.reduce((a, s) => a + days(s.from, s.lastDay), 0) -
        u.stopsRemoved.reduce((a, s) => a + days(s.from, s.until && addDays(s.until, -1)), 0),
      0,
    );
}

/** The amounts of a pasted column, one per line; null where a cell is no amount. */
export function parsePastedAmounts(text: string): (string | null)[] {
  return text
    .replace(/\r/g, "")
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) => {
      const bani = parseMoney(line.split("\t")[0]!.trim());
      return bani === null || bani < 0n ? null : String(bani);
    });
}

/** Splits an amount over weights so the parts add up to it exactly (largest remainder). */
export function distribute(total: bigint, weights: readonly bigint[]): bigint[] {
  const sum = weights.reduce((a, b) => a + b, 0n);
  const even = sum === 0n;
  const base = even ? BigInt(weights.length) : sum;
  if (base === 0n) return [];
  const parts = weights.map((w) => total * (even ? 1n : w));
  const floors = parts.map((p) => p / base);
  let left = total - floors.reduce((a, b) => a + b, 0n);
  const byRemainder = parts
    .map((p, index) => ({ index, rest: p % base }))
    .sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1));
  const result = [...floors];
  for (const { index } of byRemainder) {
    if (left === 0n) break;
    result[index] = result[index]! + 1n;
    left -= 1n;
  }
  return result;
}

/**
 * A new sum for the whole act, shared out over its elevators in proportion.
 * It becomes their price from this month on where each bills its full price;
 * with stopped or partial days, or by quarter, it holds for this act only.
 * Null when parts and hand-made lines alone already cost more, or when an
 * elevator joins or leaves in the middle of the act: its share is not known here.
 */
export function setActTotal(
  act: EditableAct,
  lines: readonly ActLine[],
  edits: readonly ActEditInput[],
  totalBani: string,
  newId: () => string,
  month: string,
): ActEditInput[] | null {
  const partial = edits.some(
    (e) =>
      (e.kind === "unit_add" && (act.quarterly || e.coverageFrom > `${month}-01`)) ||
      (e.kind === "unit_remove" && (act.quarterly || e.lastDay >= `${month}-01`)),
  );
  if (partial) return null;
  const removed = new Set(editsOf(edits, "unit_remove").map((e) => e.contractUnitId));
  const units = act.units.filter((u) => !removed.has(u.contractUnitId));
  if (units.length === 0) return null;
  const net = new Map(lines.map((l) => [l.contractUnitId, BigInt(l.netBani)]));
  const fees = [...net.values()].reduce((a, b) => a + b, 0n);
  const other = BigInt(act.netBani) - fees;
  const added = editsOf(edits, "unit_add").reduce((a, e) => a + BigInt(e.feeBani), 0n);
  const target = BigInt(totalBani) - other - added;
  if (target < 0n) return null;
  const full = units.every((u) => String(net.get(u.contractUnitId)) === u.feeBani);
  const stopsChange = edits.some((e) => e.kind === "stop_add" || e.kind === "stop_remove");
  const scope: FeeScope = full && !act.quarterly && !stopsChange ? "onward" : "month";
  const parts = distribute(
    target,
    units.map((u) => net.get(u.contractUnitId) ?? 0n),
  );
  const clean = without(edits, (e) => e.kind === "fee");
  return units.reduce<ActEditInput[]>((sofar, unit, i) => {
    const amount = String(parts[i]);
    const billed = String(net.get(unit.contractUnitId));
    return amount === billed && !stopsChange
      ? sofar
      : [
          ...sofar,
          {
            id: newId(),
            kind: "fee",
            contractUnitId: unit.contractUnitId,
            scope,
            amountBani: amount,
          },
        ];
  }, clean);
}

/** A price changed by a percentage with up to two decimals ("5", "-2,5"); null when unreadable. */
export function percentOf(priceBani: string, percent: string): string | null {
  const match = /^([+-]?)(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(percent.trim());
  if (!match) return null;
  const size = BigInt(match[2]!) * 100n + BigInt((match[3] ?? "").padEnd(2, "0") || "0");
  const factor = 10_000n + (match[1] === "-" ? -size : size);
  if (factor < 0n) return null;
  return String((BigInt(priceBani) * factor + 5_000n) / 10_000n);
}
