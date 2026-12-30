import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  actorForSession,
  canSetPhoto,
  getOwnImage,
  getUser,
  listUsers,
  readUserPhoto,
  removeUserPhoto,
  setUserPhoto,
} from "../../src/modules/identity";
import type { RoleCode, UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound, ValidationFailed } from "../../src/platform/problem";
import { createSession, createUser } from "../factories/identity";
import { jpegBytes, jpegSegment } from "../factories/jpeg";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/** ADR-120: everyone sets their own photo, the Global Admin anyone's; all signed-in staff see them. */
describeWithDb("profile photos", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let chief: UserActor;
  let admin: UserActor;
  let tech: UserActor;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    // As the app itself, so a missing grant fails here.
    pool = new Pool({ connectionString: database.url, max: 4, options: "-c role=lift_app" });
    db = drizzle(pool);
    chief = await actorFor("global_admin");
    admin = await actorFor("admin");
    tech = await actorFor("technician");
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function actorFor(role: RoleCode): Promise<UserActor> {
    const userId = await createUser(db, { role });
    const token = await createSession(db, userId, new Date(Date.now() + 3_600_000), new Date());
    const actor = await actorForSession(db, {
      sessionToken: token,
      requestId: newId(),
      now: new Date(),
    });
    if (!actor) throw new Error("no actor");
    return actor;
  }

  const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
  const small = jpegBytes({ width: 100, height: 100 });
  const audits = async (userId: string) =>
    (
      await db.execute<{ action: string }>(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${userId} ORDER BY id`,
      )
    ).rows.map((r) => r.action);

  it("a technician sets, replaces and removes their own photo, each with an audit row", async () => {
    expect(await getOwnImage(db, tech)).toBeNull();
    const first = await setUserPhoto(db, tech, { userId: tech.userId, jpeg: base64(jpegBytes()) });
    expect(await getOwnImage(db, tech)).toBe(first.image);
    const second = await setUserPhoto(db, tech, { userId: tech.userId, jpeg: base64(small) });
    // A new picture has a new address, so no browser shows the old one.
    expect(second.image).not.toBe(first.image);
    expect(Buffer.from(await readUserPhoto(db, admin, { userId: tech.userId }))).toEqual(
      Buffer.from(small),
    );

    await removeUserPhoto(db, tech, { userId: tech.userId });
    // Nothing to remove the second time: no error and no audit row.
    await removeUserPhoto(db, tech, { userId: tech.userId });
    expect(await getOwnImage(db, tech)).toBeNull();
    await expect(readUserPhoto(db, tech, { userId: tech.userId })).rejects.toThrow(NotFound);
    expect(await audits(tech.userId)).toEqual([
      "identity.user.photo_set",
      "identity.user.photo_set",
      "identity.user.photo_remove",
    ]);
  });

  it("the Global Admin sets anyone's; the list and the user page show it", async () => {
    const { image } = await setUserPhoto(db, chief, { userId: admin.userId, jpeg: base64(small) });
    expect(canSetPhoto(chief, admin.userId)).toBe(true);
    expect((await listUsers(db, chief)).find((u) => u.id === admin.userId)?.image).toBe(image);
    expect((await getUser(db, chief, admin.userId)).image).toBe(image);
    await removeUserPhoto(db, chief, { userId: admin.userId });
    expect((await getUser(db, chief, admin.userId)).image).toBeNull();
  });

  it("nobody else changes a colleague's photo, not even an administrator", async () => {
    for (const actor of [admin, tech]) {
      expect(canSetPhoto(actor, chief.userId)).toBe(false);
      await expect(
        setUserPhoto(db, actor, { userId: chief.userId, jpeg: base64(small) }),
      ).rejects.toThrow(Forbidden);
      await expect(removeUserPhoto(db, actor, { userId: chief.userId })).rejects.toThrow(Forbidden);
    }
  });

  it("stores a phone's picture without its metadata", async () => {
    const withPlace = jpegBytes({ width: 100, height: 100, extra: jpegSegment(0xe1, [1]) });
    await setUserPhoto(db, tech, { userId: tech.userId, jpeg: base64(withPlace) });
    expect(Buffer.from(await readUserPhoto(db, tech, { userId: tech.userId }))).toEqual(
      Buffer.from(small),
    );
    await removeUserPhoto(db, tech, { userId: tech.userId });
  });

  it("refuses anything but a small square JPEG", async () => {
    const wide = jpegBytes({ width: 320, height: 100 });
    for (const bytes of [wide, new TextEncoder().encode("<svg onload=alert(1)>")]) {
      await expect(
        setUserPhoto(db, tech, { userId: tech.userId, jpeg: base64(bytes) }),
      ).rejects.toThrow(ValidationFailed);
    }
    expect(await getOwnImage(db, tech)).toBeNull();
  });

  it("answers not found for an unknown user and a malformed id", async () => {
    await expect(readUserPhoto(db, tech, { userId: newId() })).rejects.toThrow(NotFound);
    await expect(readUserPhoto(db, tech, { userId: "../etc" })).rejects.toThrow(NotFound);
    const gone = { userId: newId(), jpeg: base64(small) };
    await expect(setUserPhoto(db, chief, gone)).rejects.toThrow(NotFound);
    await expect(removeUserPhoto(db, chief, { userId: gone.userId })).rejects.toThrow(NotFound);
  });
});
