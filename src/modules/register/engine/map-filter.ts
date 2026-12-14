/**
 * Pure rules for the elevator map page (ADR-071). No I/O.
 *
 * A building's pin colour: red when any of its lifts is stopped today, grey
 * when nobody has checked the pin (address lookup or import), else blue.
 */
import { distanceM } from "./location";

export type PinState = "working" | "stopped" | "unchecked";

export interface MapFilterBuilding {
  id: string;
  checked: boolean;
  addressLine: string;
  locality: string;
  clientName: string;
  elevators: readonly { id: string; code: string }[];
}

export interface MapFilter {
  state?: PinState | null;
  locality?: string | null;
  /** Free text over address, locality, client and lift codes. */
  q?: string | null;
  /** Only buildings with one of these lifts ("only my lifts"). */
  elevatorIds?: ReadonlySet<string> | null;
}

export function pinState(b: MapFilterBuilding, stopped: ReadonlySet<string>): PinState {
  if (b.elevators.some((e) => stopped.has(e.id))) return "stopped";
  return b.checked ? "working" : "unchecked";
}

const fold = (v: string) =>
  v
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("ro")
    .trim();

export function filterMapBuildings<T extends MapFilterBuilding>(
  buildings: readonly T[],
  stopped: ReadonlySet<string>,
  filter: MapFilter,
): T[] {
  const q = filter.q ? fold(filter.q) : "";
  return buildings.filter((b) => {
    if (filter.state && pinState(b, stopped) !== filter.state) return false;
    if (filter.locality && b.locality !== filter.locality) return false;
    if (filter.elevatorIds && !b.elevators.some((e) => filter.elevatorIds!.has(e.id))) return false;
    if (!q) return true;
    const text = fold(
      [b.addressLine, b.locality, b.clientName, ...b.elevators.map((e) => e.code)].join(" "),
    );
    return q.split(/\s+/).every((word) => text.includes(word));
  });
}

/** How many buildings show each colour, for the legend. */
export function countByState(
  buildings: readonly MapFilterBuilding[],
  stopped: ReadonlySet<string>,
): Record<PinState, number> {
  const counts: Record<PinState, number> = { working: 0, stopped: 0, unchecked: 0 };
  for (const b of buildings) counts[pinState(b, stopped)] += 1;
  return counts;
}

/** The `limit` buildings closest to a point, nearest first, with their distance in metres. */
export function nearestBuildings<T extends { lat: number; lon: number }>(
  buildings: readonly T[],
  here: { lat: number; lon: number },
  limit: number,
): (T & { distanceM: number })[] {
  return buildings
    .map((b) => ({ ...b, distanceM: Math.round(distanceM(here, b)) }))
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, limit);
}
