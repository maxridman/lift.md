/**
 * Pure rules for building pins (ADR-071). No I/O.
 */

/** Moldova's extent with a margin of about 10 km, so border villages still fit. */
export const MOLDOVA_BOUNDS = { south: 45.35, north: 48.6, west: 26.5, east: 30.25 } as const;

export function insideMoldova(lat: number, lon: number): boolean {
  const b = MOLDOVA_BOUNDS;
  return lat >= b.south && lat <= b.north && lon >= b.west && lon <= b.east;
}

const EARTH_RADIUS_M = 6_371_000;

/** Great-circle distance in metres (haversine). */
export function distanceM(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Six decimals (about 10 cm), the column's scale, as the string Postgres numeric takes. */
export function coordinate(value: number): string {
  return value.toFixed(6);
}

interface Address {
  addressLine: string;
  locality: string;
  district?: string | null | undefined;
}

const norm = (v: string | null | undefined) => (v ?? "").trim().toLocaleLowerCase("ro");

/**
 * Whether an address edit moves the building, so its pin needs a fresh look
 * (ADR-071): a changed street, locality or district. Spacing and case don't count.
 */
export function addressMoved(before: Address, after: Address): boolean {
  return (
    norm(before.addressLine) !== norm(after.addressLine) ||
    norm(before.locality) !== norm(after.locality) ||
    norm(before.district) !== norm(after.district)
  );
}
