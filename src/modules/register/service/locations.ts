import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import {
  countUnpinnedBuildings,
  type LocationRow,
  selectLocationForUpdate,
  selectMapBuildings,
  writeLocation,
} from "../db/locations";
import { coordinate } from "../engine/location";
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
