import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createFakeGeocoder } from "../../src/integrations/nominatim/fake";
import {
  clearLocation,
  createBuilding,
  createClient,
  createElevator,
  listMapBuildings,
  lookupMissingPins,
  markLocationChecked,
  requestPinLookup,
  setLocation,
  updateBuilding,
} from "../../src/modules/register";
import { listStoppedElevatorIds, recordIdlePeriod } from "../../src/modules/servicing";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { pinLookupHandler } from "../../src/worker/handlers/register-pins";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Elevator map, phase 2 (ADR-071): one pin per building, set at once from the
 * office or a phone with no approval step, checked unless it came from a
 * lookup, every change audited with old and new position; an address edit
 * puts the pin back to "not checked"; the map lists pinned buildings with
 * their active lifts and which lifts are stopped today.
 */
describeWithDb("elevator map: building pins", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let office: UserActor;
  let technician: UserActor;
  let sales: UserActor;
  let nobody: UserActor;
  const deps = {
    periodLock: { isLockedFrom: async () => false },
    now: () => new Date("2026-12-14T09:00:00Z"),
  };

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  async function building(addressLine = "str. Ismail 5") {
    const { id: clientId } = await createClient(db, office, {
      legalName: `Asociația ${newId().slice(-6)}`,
      legalAddress: `${addressLine}, Chișinău`,
    });
    const { id: buildingId } = await createBuilding(db, office, {
      clientId,
      type: "residential",
      addressLine,
    });
    const { id: elevatorId } = await createElevator(db, office, {
      buildingId,
      entrance: "scara 1",
    });
    return { clientId, buildingId, elevatorId };
  }

  async function pin(buildingId: string) {
    const { rows } = await db.execute<{
      lat: string | null;
      lon: string | null;
      location_source: string | null;
      location_precision: string | null;
      location_accuracy_m: number | null;
      location_checked_at: Date | null;
      location_set_by: string | null;
    }>(
      sql`SELECT lat::text, lon::text, location_source, location_precision, location_accuracy_m,
                 location_checked_at, location_set_by
            FROM register.building WHERE id = ${buildingId}`,
    );
    return rows[0]!;
  }

  async function audits(buildingId: string) {
    const { rows } = await db.execute<{ action: string; before: unknown; after: unknown }>(
      sql`SELECT action, before, after FROM audit.audit_log
           WHERE entity_id = ${buildingId} AND action LIKE 'register.location.%' ORDER BY id`,
    );
    return rows;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    office = actor(await createUser(db, { role: "admin" }), "admin", PERMISSION_CODES);
    technician = actor(await createUser(db, { role: "technician" }), "technician", [
      "register.read",
      "register.map.read",
      "register.location.write",
      "servicing.read",
      "servicing.idle.write",
    ]);
    sales = actor(await createUser(db, { role: "sales" }), "sales", [
      "register.read",
      "register.map.read",
    ]);
    nobody = actor(await createUser(db, { role: "sales" }), "sales", ["register.read"]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("sets a pin from the office at once, checked, and audits it", async () => {
    const { buildingId } = await building();
    await setLocation(
      db,
      office,
      { buildingId, lat: 47.0245, lon: 28.8323, source: "manual" },
      deps,
    );
    const row = await pin(buildingId);
    expect(row).toMatchObject({
      lat: "47.024500",
      lon: "28.832300",
      location_source: "manual",
      location_precision: "exact",
      location_accuracy_m: null,
      location_set_by: office.userId,
    });
    expect(row.location_checked_at).not.toBeNull();
    expect(await audits(buildingId)).toEqual([
      expect.objectContaining({
        action: "register.location.set",
        before: null,
        after: expect.objectContaining({ lat: "47.024500", source: "manual" }),
      }),
    ]);
  });

  it("sets a pin from a phone through one of the building's lifts, keeping the accuracy and the old position", async () => {
    const { buildingId, elevatorId } = await building("bd. Dacia 20");
    await setLocation(db, office, { buildingId, lat: 47.0, lon: 28.86, source: "manual" }, deps);
    const done = await setLocation(
      db,
      technician,
      { elevatorId, lat: 47.001, lon: 28.861, source: "field", accuracyM: 12 },
      deps,
    );
    expect(done.buildingId).toBe(buildingId);
    expect(await pin(buildingId)).toMatchObject({
      lat: "47.001000",
      location_source: "field",
      location_accuracy_m: 12,
      location_set_by: technician.userId,
    });
    const [, moved] = await audits(buildingId);
    expect(moved).toMatchObject({
      action: "register.location.set",
      before: { lat: "47.000000", lon: "28.860000", source: "manual" },
      after: { lat: "47.001000", source: "field", accuracyM: 12, fromElevatorId: elevatorId },
    });
  });

  it("refuses points outside Moldova, both targets at once, unknown targets and users without the right", async () => {
    const { buildingId, elevatorId } = await building();
    await expect(
      setLocation(db, office, { buildingId, lat: 44.43, lon: 26.1, source: "manual" }, deps),
    ).rejects.toThrow();
    await expect(
      setLocation(
        db,
        office,
        { buildingId, elevatorId, lat: 47, lon: 28.8, source: "manual" },
        deps,
      ),
    ).rejects.toThrow();
    await expect(
      setLocation(db, office, { buildingId: newId(), lat: 47, lon: 28.8, source: "manual" }, deps),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      setLocation(db, sales, { buildingId, lat: 47, lon: 28.8, source: "manual" }, deps),
    ).rejects.toMatchObject({ status: 403 });
    expect((await pin(buildingId)).lat).toBeNull();
  });

  it("marks an unchecked pin checked once, and clears a pin", async () => {
    const { buildingId } = await building();
    await expect(markLocationChecked(db, office, { buildingId }, deps)).rejects.toMatchObject({
      code: "no_location",
    });
    // A pin from the address lookup (phase 3) is not checked.
    await db.execute(sql`UPDATE register.building
      SET lat = 47.01, lon = 28.85, location_source = 'geocoded', location_precision = 'house',
          location_set_at = now()
      WHERE id = ${buildingId}`);
    await markLocationChecked(db, technician, { buildingId }, deps);
    expect((await pin(buildingId)).location_checked_at).not.toBeNull();
    await expect(markLocationChecked(db, office, { buildingId }, deps)).rejects.toMatchObject({
      code: "unchanged",
    });
    await clearLocation(db, office, { buildingId });
    expect(await pin(buildingId)).toMatchObject({ lat: null, location_source: null });
    expect((await audits(buildingId)).map((a) => a.action)).toEqual([
      "register.location.check",
      "register.location.clear",
    ]);
  });

  it("puts a checked pin back to not checked when the address changes, not on a name change", async () => {
    const { buildingId } = await building("str. Columna 100");
    await setLocation(db, office, { buildingId, lat: 47.02, lon: 28.83, source: "manual" }, deps);
    await updateBuilding(
      db,
      office,
      { buildingId, name: "Bloc A", addressLine: "str. Columna 100" },
      deps,
    );
    expect((await pin(buildingId)).location_checked_at).not.toBeNull();
    await updateBuilding(db, office, { buildingId, addressLine: "str. Columna 102" }, deps);
    const row = await pin(buildingId);
    expect(row.location_checked_at).toBeNull();
    expect(row.lat).toBe("47.020000");
  });

  it("lists pinned buildings with their lifts for anyone with the map, and counts the rest", async () => {
    const pinned = await building("str. Mitropolit Varlaam 60");
    await setLocation(
      db,
      office,
      { buildingId: pinned.buildingId, lat: 47.03, lon: 28.84, source: "manual" },
      deps,
    );
    await building("str. Fără Pin 1");
    const map = await listMapBuildings(db, sales);
    const row = map.buildings.find((b) => b.id === pinned.buildingId);
    expect(row).toMatchObject({
      lat: 47.03,
      lon: 28.84,
      checked: true,
      clientId: pinned.clientId,
      elevators: [expect.objectContaining({ id: pinned.elevatorId, entrance: "scara 1" })],
    });
    expect(map.buildings.every((b) => b.elevators.length > 0)).toBe(true);
    expect(map.unpinned).toBeGreaterThan(0);
    await expect(listMapBuildings(db, nobody)).rejects.toMatchObject({ status: 403 });
  });

  it("names the lifts stopped today, and not those back in service", async () => {
    const stopped = await building();
    const back = await building();
    await recordIdlePeriod(
      db,
      technician,
      { elevatorId: stopped.elevatorId, from: "2026-12-10", reason: "breakdown" },
      deps,
    );
    await recordIdlePeriod(
      db,
      technician,
      { elevatorId: back.elevatorId, from: "2026-12-01", until: "2026-12-05", reason: "other" },
      deps,
    );
    const ids = await listStoppedElevatorIds(db, sales, deps);
    expect(ids).toContain(stopped.elevatorId);
    expect(ids).not.toContain(back.elevatorId);
    await expect(listStoppedElevatorIds(db, nobody, deps)).rejects.toMatchObject({ status: 403 });
  });

  it("finds missing pins by address, unchecked, paced, leaving manual pins and misses alone", async () => {
    const known = await building("str. Cunoscută 1");
    const manual = await building("str. Manuală 2");
    await setLocation(
      db,
      office,
      { buildingId: manual.buildingId, lat: 47.05, lon: 28.8, source: "manual" },
      deps,
    );
    const geocoder = createFakeGeocoder(
      {
        "str. Cunoscută 1, Chișinău": { lat: 47.0301, lon: 28.8402, precision: "house" },
        "str. Departe 3, Chișinău": { lat: 44.43, lon: 26.1, precision: "house" },
      },
      {},
    );
    const far = await building("str. Departe 3");
    const pauses: number[] = [];
    const result = await lookupMissingPins(
      db,
      technician,
      geocoder,
      { pauseMs: 1100, sleep: async (ms) => void pauses.push(ms) },
      deps,
    );
    expect(result.found).toBe(1);
    expect(result.looked).toBe(result.found + result.notFound);
    expect(pauses).toHaveLength(result.looked - 1);
    expect(pauses.every((ms) => ms === 1100)).toBe(true);
    expect(geocoder.calls.map((c) => c.addressLine)).not.toContain("str. Manuală 2");
    expect(await pin(known.buildingId)).toMatchObject({
      lat: "47.030100",
      location_source: "geocoded",
      location_precision: "house",
      location_checked_at: null,
      location_set_by: technician.userId,
    });
    expect((await pin(far.buildingId)).lat).toBeNull();
    expect((await pin(manual.buildingId)).location_source).toBe("manual");
    await expect(
      lookupMissingPins(db, sales, geocoder, { pauseMs: 0 }, deps),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("queues the lookup for the worker, which runs it on the requester's behalf", async () => {
    await building("str. Nouă 7");
    const { missing } = await requestPinLookup(db, office);
    expect(missing).toBeGreaterThan(0);
    const { rows } = await db.execute<{ event_type: string; payload: { userId: string } }>(
      sql`SELECT event_type, payload FROM platform.outbox
           WHERE event_type = 'register.location.lookup_requested.v1'`,
    );
    expect(rows.at(-1)?.payload.userId).toBe(office.userId);
    await expect(requestPinLookup(db, sales)).rejects.toMatchObject({ status: 403 });

    const handle = pinLookupHandler(db, createFakeGeocoder(), { pauseMs: 0 });
    const outcome = await handle({
      data: { eventId: newId(), payload: { userId: office.userId } },
    });
    expect(outcome).toMatchObject({ found: expect.any(Number) });
    expect((await listMapBuildings(db, sales)).unpinned).toBe(0);
    await expect(requestPinLookup(db, office)).rejects.toMatchObject({
      code: "nothing_to_look_up",
    });
  });
});
