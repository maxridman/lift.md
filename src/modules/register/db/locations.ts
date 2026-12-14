import { and, eq, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { building, client, elevator } from "./schema";

/**
 * Building pins (ADR-071): reads and writes of the location columns of
 * register.building, and the map's read of pinned buildings with their lifts.
 */
export interface LocationRow {
  buildingId: string;
  archivedAt: Date | null;
  lat: string | null;
  lon: string | null;
  source: string | null;
  precision: string | null;
  accuracyM: number | null;
  setAt: Date | null;
  checkedAt: Date | null;
}

const LOCATION_COLUMNS = {
  buildingId: building.id,
  archivedAt: building.archivedAt,
  lat: building.lat,
  lon: building.lon,
  source: building.locationSource,
  precision: building.locationPrecision,
  accuracyM: building.locationAccuracyM,
  setAt: building.locationSetAt,
  checkedAt: building.locationCheckedAt,
};

/** A building's pin, locked for update; by building or through one of its lifts. */
export async function selectLocationForUpdate(
  tx: DbExecutor,
  target: { buildingId?: string | undefined; elevatorId?: string | undefined },
): Promise<LocationRow | undefined> {
  const buildingId = target.buildingId ?? (await buildingOfElevator(tx, target.elevatorId!));
  if (!buildingId) return undefined;
  const [row] = await tx
    .select(LOCATION_COLUMNS)
    .from(building)
    .where(eq(building.id, buildingId))
    .limit(1)
    .for("update");
  return row;
}

async function buildingOfElevator(tx: DbExecutor, elevatorId: string): Promise<string | undefined> {
  const [row] = await tx
    .select({ buildingId: elevator.buildingId })
    .from(elevator)
    .where(and(eq(elevator.id, elevatorId), isNull(elevator.archivedAt)))
    .limit(1);
  return row?.buildingId;
}

export interface LocationWrite {
  lat: string | null;
  lon: string | null;
  locationSource: string | null;
  locationPrecision: string | null;
  locationAccuracyM: number | null;
  locationSetAt: Date | null;
  locationSetBy: string | null;
  locationCheckedAt: Date | null;
  locationCheckedBy: string | null;
}

export async function writeLocation(
  tx: DbExecutor,
  buildingId: string,
  set: Partial<LocationWrite>,
): Promise<void> {
  await tx.update(building).set(set).where(eq(building.id, buildingId));
}

export interface MapBuildingRow {
  id: string;
  lat: string;
  lon: string;
  checked: boolean;
  source: string;
  precision: string | null;
  type: "residential" | "commercial";
  addressLine: string;
  locality: string;
  clientId: string;
  clientName: string;
  elevators: { id: string; code: string; entrance: string | null }[];
}

/** Pinned, live buildings of live clients that have at least one active lift. */
export async function selectMapBuildings(db: DbExecutor): Promise<MapBuildingRow[]> {
  const { rows } = await db.execute<{
    id: string;
    lat: string;
    lon: string;
    checked: boolean;
    source: string;
    precision: string | null;
    type: "residential" | "commercial";
    address_line: string;
    locality: string;
    client_id: string;
    client_name: string;
    elevators: { id: string; code: string; entrance: string | null }[];
  }>(sql`
    SELECT b.id, b.lat::text AS lat, b.lon::text AS lon,
           b.location_checked_at IS NOT NULL AS checked,
           b.location_source AS source, b.location_precision AS precision,
           b.type, b.address_line, b.locality, c.id AS client_id,
           coalesce(c.short_name, c.legal_name) AS client_name,
           json_agg(json_build_object('id', e.id, 'code', e.internal_code, 'entrance', e.entrance)
                    ORDER BY e.internal_code) AS elevators
      FROM register.building b
      JOIN register.client c ON c.id = b.client_id AND c.archived_at IS NULL
      JOIN register.elevator e ON e.building_id = b.id AND e.archived_at IS NULL AND e.status = 'active'
     WHERE b.lat IS NOT NULL AND b.archived_at IS NULL
     GROUP BY b.id, c.id
     ORDER BY b.locality, b.address_line, b.id`);
  return rows.map((r) => ({
    id: r.id,
    lat: r.lat,
    lon: r.lon,
    checked: r.checked,
    source: r.source,
    precision: r.precision,
    type: r.type,
    addressLine: r.address_line,
    locality: r.locality,
    clientId: r.client_id,
    clientName: r.client_name,
    elevators: r.elevators,
  }));
}

/** How many live buildings with an active lift still have no pin. */
export async function countUnpinnedBuildings(db: DbExecutor): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n
      FROM register.building b
      JOIN register.client c ON c.id = b.client_id AND c.archived_at IS NULL
     WHERE b.lat IS NULL AND b.archived_at IS NULL
       AND EXISTS (SELECT 1 FROM register.elevator e
                    WHERE e.building_id = b.id AND e.archived_at IS NULL AND e.status = 'active')`);
  return rows[0]?.n ?? 0;
}

/** Live buildings without a pin, for the address lookup (phase 3). */
export async function selectUnpinnedBuildings(db: DbExecutor, limit: number) {
  return db
    .select({
      id: building.id,
      addressLine: building.addressLine,
      locality: building.locality,
      district: building.district,
    })
    .from(building)
    .innerJoin(client, eq(client.id, building.clientId))
    .where(and(isNull(building.lat), isNull(building.archivedAt), isNull(client.archivedAt)))
    .orderBy(building.locality, building.addressLine, building.id)
    .limit(limit);
}
