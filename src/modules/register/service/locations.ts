import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import {
  countUnpinnedBuildings,
  type LocationRow,
  selectLocationForUpdate,
  selectMapBuildings,
  selectUnpinnedBuildings,
  writeLocation,
} from "../db/locations";
import { coordinate, insideMoldova } from "../engine/location";
import type { Geocoder } from "../ports";
import { locationTargetSchema, setLocationSchema } from "../schemas";
import { actingUserId, type Deps, nowOf } from "./common";

/**
 * Building pins (ADR-071). Lifts share their building's pin. There is no
 * approval step (Max, 2026-12-14): a pin placed in the office or sent from a
 * phone applies at once and counts as checked; anyone allowed can move it
 * later. Lookups and imports leave it not checked (grey) until someone moves
 * it or marks it checked. Every change keeps the old and new position in the
 * audit trail.
 */
const MAP = "register.map.read" satisfies PermissionCode;
const WRITE = "register.location.write" satisfies PermissionCode;

function snapshot(row: LocationRow) {
  return row.lat === null
    ? null
    : {
        lat: row.lat,
        lon: row.lon,
        source: row.source,
        precision: row.precision,
        accuracyM: row.accuracyM,
        checked: row.checkedAt !== null,
      };
}

async function lockedLocation(
  tx: Parameters<Parameters<Db["transaction"]>[0]>[0],
  target: { buildingId?: string | undefined; elevatorId?: string | undefined },
): Promise<LocationRow> {
  const row = await selectLocationForUpdate(tx, target);
  if (!row || row.archivedAt) throw new NotFound();
  return row;
}

/** Puts the building's pin at a point placed on a map or sent from a phone on site. */
export async function setLocation(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setLocationSchema>,
  deps: Deps = {},
): Promise<{ buildingId: string }> {
  authorize(ctx, WRITE);
  const data = setLocationSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  const now = nowOf(deps);
  return db.transaction(async (tx) => {
    const before = await lockedLocation(tx, data);
    const set = {
      lat: coordinate(data.lat),
      lon: coordinate(data.lon),
      locationSource: data.source,
      locationPrecision: "exact",
      locationAccuracyM: data.source === "field" ? (data.accuracyM ?? null) : null,
      locationSetAt: now,
      locationSetBy: by,
      locationCheckedAt: now,
      locationCheckedBy: by,
    };
    await writeLocation(tx, before.buildingId, set);
    await recordAudit(tx, ctx, {
      action: "register.location.set",
      entityType: "building",
      entityId: before.buildingId,
      before: snapshot(before),
      after: {
        lat: set.lat,
        lon: set.lon,
        source: set.locationSource,
        accuracyM: set.locationAccuracyM,
        ...(data.elevatorId ? { fromElevatorId: data.elevatorId } : {}),
      },
    });
    return { buildingId: before.buildingId };
  });
}

/** Confirms a pin from the address lookup or an import as right where it is. */
export async function markLocationChecked(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof locationTargetSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, WRITE);
  const target = locationTargetSchema.parse(input);
  const by = actingUserId(ctx, WRITE);
  const now = nowOf(deps);
  await db.transaction(async (tx) => {
    const before = await lockedLocation(tx, target);
    if (before.lat === null) throw new Conflict("no_location");
    if (before.checkedAt) throw new Conflict("unchanged");
    await writeLocation(tx, before.buildingId, {
      locationCheckedAt: now,
      locationCheckedBy: by,
    });
    await recordAudit(tx, ctx, {
      action: "register.location.check",
      entityType: "building",
      entityId: before.buildingId,
      before: snapshot(before),
      after: { checked: true },
    });
  });
}

/** Removes a wrong pin; the building shows as "No location yet" again. */
export async function clearLocation(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof locationTargetSchema>,
): Promise<void> {
  authorize(ctx, WRITE);
  const target = locationTargetSchema.parse(input);
  actingUserId(ctx, WRITE);
  await db.transaction(async (tx) => {
    const before = await lockedLocation(tx, target);
    if (before.lat === null) throw new Conflict("no_location");
    await writeLocation(tx, before.buildingId, {
      lat: null,
      lon: null,
      locationSource: null,
      locationPrecision: null,
      locationAccuracyM: null,
      locationSetAt: null,
      locationSetBy: null,
      locationCheckedAt: null,
      locationCheckedBy: null,
    });
    await recordAudit(tx, ctx, {
      action: "register.location.clear",
      entityType: "building",
      entityId: before.buildingId,
      before: snapshot(before),
      after: null,
    });
  });
}

export interface MapBuilding {
  id: string;
  lat: number;
  lon: number;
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

/** Every pinned building with its active lifts, and how many still have no pin. */
export async function listMapBuildings(
  db: Db,
  ctx: ActorContext,
): Promise<{ buildings: MapBuilding[]; unpinned: number }> {
  authorize(ctx, MAP);
  const [rows, unpinned] = await Promise.all([selectMapBuildings(db), countUnpinnedBuildings(db)]);
  return {
    buildings: rows.map((r) => ({ ...r, lat: Number(r.lat), lon: Number(r.lon) })),
    unpinned,
  };
}

export const PIN_LOOKUP_REQUESTED = "register.location.lookup_requested.v1";
export const PIN_LOOKUP_SUBSCRIBER = "register.location.lookup";
/** One run looks up at most this many buildings (about 9 minutes at one a second). */
export const PIN_LOOKUP_LIMIT = 500;

/**
 * "Find missing pins": asks the worker to look up every building without a
 * pin by its address (ADR-071). The lookup runs on the user's behalf; what it
 * finds lands as "not checked" (grey).
 */
export async function requestPinLookup(db: Db, ctx: ActorContext): Promise<{ missing: number }> {
  authorize(ctx, WRITE);
  const by = actingUserId(ctx, WRITE);
  const missing = await countUnpinnedBuildings(db);
  if (missing === 0) throw new Conflict("nothing_to_look_up");
  await db.transaction(async (tx) => {
    const requestId = ctx.requestId;
    await emit(tx, ctx, {
      type: PIN_LOOKUP_REQUESTED,
      aggregateType: "building",
      aggregateId: requestId,
      payload: { userId: by },
    });
    await recordAudit(tx, ctx, {
      action: "register.location.lookup_requested",
      entityType: "building",
      entityId: "all",
      before: null,
      after: { missing },
    });
  });
  return { missing };
}

export interface PinLookupResult {
  looked: number;
  found: number;
  notFound: number;
}

/**
 * The worker's side of "Find missing pins": one address at a time, `pauseMs`
 * apart (Nominatim allows one request a second). A hit outside Moldova counts
 * as not found. A building pinned by someone meanwhile is left alone. Each
 * pin is its own transaction and audit row, so a crash keeps what was found.
 */
export async function lookupMissingPins(
  db: Db,
  ctx: ActorContext,
  geocoder: Geocoder,
  options: { pauseMs: number; limit?: number; sleep?: (ms: number) => Promise<void> },
  deps: Deps = {},
): Promise<PinLookupResult> {
  authorize(ctx, WRITE);
  const by = actingUserId(ctx, WRITE);
  const sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const rows = await selectUnpinnedBuildings(db, options.limit ?? PIN_LOOKUP_LIMIT);
  const result: PinLookupResult = { looked: 0, found: 0, notFound: 0 };
  for (const row of rows) {
    if (result.looked > 0) await sleep(options.pauseMs);
    result.looked += 1;
    const hit = await geocoder.geocode(row);
    if (!hit || !insideMoldova(hit.lat, hit.lon)) {
      result.notFound += 1;
      continue;
    }
    const placed = await db.transaction(async (tx) => {
      const before = await selectLocationForUpdate(tx, { buildingId: row.id });
      if (!before || before.archivedAt || before.lat !== null) return false;
      const after = {
        lat: coordinate(hit.lat),
        lon: coordinate(hit.lon),
        locationSource: "geocoded",
        locationPrecision: hit.precision,
        locationSetAt: nowOf(deps),
        locationSetBy: by,
      };
      await writeLocation(tx, row.id, after);
      await recordAudit(tx, ctx, {
        action: "register.location.set",
        entityType: "building",
        entityId: row.id,
        before: null,
        after: { lat: after.lat, lon: after.lon, source: "geocoded", precision: hit.precision },
      });
      return true;
    });
    if (placed) result.found += 1;
  }
  return result;
}

/**
 * A pin from the import's Latitude/Longitude columns (ADR-071), inside the
 * commit's transaction. Fills only a building without a pin, and lands as
 * "not checked" like a lookup. Not exported from the module: the import
 * commit has already authorized `register.import`.
 */
export async function placeImportedPin(
  tx: DbExecutor,
  ctx: ActorContext,
  buildingId: string,
  pin: { lat: number; lon: number },
  deps: Deps = {},
): Promise<void> {
  const before = await selectLocationForUpdate(tx, { buildingId });
  if (!before || before.lat !== null) return;
  const lat = coordinate(pin.lat);
  const lon = coordinate(pin.lon);
  await writeLocation(tx, buildingId, {
    lat,
    lon,
    locationSource: "import",
    locationPrecision: "exact",
    locationSetAt: nowOf(deps),
    locationSetBy: actingUserId(ctx, "register.import"),
  });
  await recordAudit(tx, ctx, {
    action: "register.location.set",
    entityType: "building",
    entityId: buildingId,
    before: null,
    after: { lat, lon, source: "import" },
  });
}
