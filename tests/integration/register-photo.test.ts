import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  createBuilding,
  createClient,
  createElevator,
  getElevator,
  setElevatorPhoto,
} from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Elevator profile photo (Max, 2026-12-14): optional, set from the phone or
 * the CRM by anyone with register.elevator.photo, only from an image the
 * caller uploaded for this purpose, and every change is audited.
 */
describeWithDb("register: elevator photo", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let office: UserActor;
  let technician: UserActor;
  let reader: UserActor;

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  async function elevator() {
    const { id: clientId } = await createClient(db, office, {
      legalName: `Asociația ${newId().slice(-6)}`,
      legalAddress: "str. Ismail 5, Chișinău",
    });
    const { id: buildingId } = await createBuilding(db, office, {
      clientId,
      type: "residential",
      addressLine: "str. Ismail 5",
    });
    const { id } = await createElevator(db, office, { buildingId, entrance: "scara 1" });
    return id;
  }

  async function upload(by: UserActor, ownerModule = "liftphoto", status = "verified") {
    const id = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      VALUES (${id}, 'files', ${`${ownerModule}/${id}`}, 'lift.jpg', 'image/jpeg', 10, ${"c".repeat(64)}, ${ownerModule}, ${by.userId}, ${status}, 'clean')`);
    return id;
  }

  async function audits(elevatorId: string) {
    const { rows } = await db.execute<{ before: unknown; after: unknown }>(
      sql`SELECT before, after FROM audit.audit_log
           WHERE entity_id = ${elevatorId} AND action = 'register.elevator.photo' ORDER BY id`,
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
      "register.elevator.photo",
    ]);
    reader = actor(await createUser(db, { role: "sales" }), "sales", ["register.read"]);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("sets, replaces and removes the photo, auditing each change", async () => {
    const id = await elevator();
    const first = await upload(technician);
    await setElevatorPhoto(db, technician, { elevatorId: id, fileId: first });
    expect((await getElevator(db, reader, id)).photoFileId).toBe(first);

    const second = await upload(office);
    await setElevatorPhoto(db, office, { elevatorId: id, fileId: second });
    expect((await getElevator(db, reader, id)).photoFileId).toBe(second);

    await setElevatorPhoto(db, technician, { elevatorId: id, fileId: null });
    expect((await getElevator(db, reader, id)).photoFileId).toBeNull();

    expect(await audits(id)).toEqual([
      { before: { photoFileId: null }, after: { photoFileId: first } },
      { before: { photoFileId: first }, after: { photoFileId: second } },
      { before: { photoFileId: second }, after: { photoFileId: null } },
    ]);
  });

  it("writes nothing when the photo is unchanged", async () => {
    const id = await elevator();
    const file = await upload(technician);
    await setElevatorPhoto(db, technician, { elevatorId: id, fileId: file });
    await setElevatorPhoto(db, technician, { elevatorId: id, fileId: file });
    expect(await audits(id)).toHaveLength(1);
  });

  it("refuses a caller without the photo permission", async () => {
    const id = await elevator();
    const file = await upload(reader);
    await expect(setElevatorPhoto(db, reader, { elevatorId: id, fileId: file })).rejects.toThrow(
      Forbidden,
    );
  });

  it("refuses another user's file, another module's file and a rejected upload", async () => {
    const id = await elevator();
    for (const fileId of [
      await upload(office),
      await upload(technician, "servicing"),
      await upload(technician, "liftphoto", "rejected"),
    ]) {
      await expect(setElevatorPhoto(db, technician, { elevatorId: id, fileId })).rejects.toThrow();
    }
    expect((await getElevator(db, reader, id)).photoFileId).toBeNull();
    expect(await audits(id)).toHaveLength(0);
  });

  it("answers not found for an unknown lift", async () => {
    const file = await upload(technician);
    await expect(
      setElevatorPhoto(db, technician, { elevatorId: newId(), fileId: file }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
