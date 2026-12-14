import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { actorForSession, roleDefaults, syncCatalog } from "../../src/modules/identity";
import { PERMISSION_CODES, ROLE_CODES } from "../../src/platform/actor";
import type { Db } from "../../src/platform/db/transaction";
import { newId } from "../../src/platform/ids";
import { addOverride, createSession, createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

const now = new Date("2027-03-01T12:00:00Z");
const hourLater = new Date(now.getTime() + 3_600_000);
const hourEarlier = new Date(now.getTime() - 3_600_000);

describeWithDb("identity core", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: Db;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function rows(query: ReturnType<typeof sql>): Promise<Record<string, unknown>[]> {
    return (await db.execute(query)).rows;
  }

  describe("catalog seed", () => {
    it("is applied by the migration run, matching code", async () => {
      const roles = await rows(sql`SELECT code FROM identity.role ORDER BY code COLLATE "C"`);
      expect(roles.map((r) => r.code)).toEqual([...ROLE_CODES].sort());
      const permissions = await rows(
        sql`SELECT code FROM identity.permission ORDER BY code COLLATE "C"`,
      );
      expect(permissions.map((p) => p.code)).toEqual([...PERMISSION_CODES].sort());
      const tech = await rows(
        sql`SELECT permission_code FROM identity.role_permission WHERE role_code = 'technician' ORDER BY permission_code COLLATE "C"`,
      );
      expect(tech.map((r) => r.permission_code)).toEqual([...roleDefaults("technician")].sort());
    });

    it("is idempotent and keeps role edits made in the app (ADR-045)", async () => {
      await db.execute(
        sql`INSERT INTO identity.role_permission VALUES ('technician', 'billing.read')`,
      );
      await db.execute(
        sql`DELETE FROM identity.role_permission WHERE role_code = 'technician' AND permission_code = 'servicing.read'`,
      );
      await syncCatalog(db);
      await syncCatalog(db);
      const tech = await rows(
        sql`SELECT permission_code FROM identity.role_permission WHERE role_code = 'technician' ORDER BY permission_code COLLATE "C"`,
      );
      const edited = [...roleDefaults("technician"), "billing.read"]
        .filter((c) => c !== "servicing.read")
        .sort();
      expect(tech.map((r) => r.permission_code)).toEqual(edited);
      // Put the defaults back for the tests below.
      await db.execute(
        sql`DELETE FROM identity.role_permission WHERE role_code = 'technician' AND permission_code = 'billing.read'`,
      );
      await db.execute(
        sql`INSERT INTO identity.role_permission VALUES ('technician', 'servicing.read')`,
      );
    });

    it("gives a permission that is new in code to the roles whose defaults have it", async () => {
      await db.execute(
        sql`DELETE FROM identity.role_permission WHERE permission_code = 'servicing.log.write'`,
      );
      await db.execute(sql`DELETE FROM identity.permission WHERE code = 'servicing.log.write'`);
      await syncCatalog(db);
      const holders = await rows(
        sql`SELECT role_code FROM identity.role_permission WHERE permission_code = 'servicing.log.write' ORDER BY role_code COLLATE "C"`,
      );
      expect(holders.map((r) => r.role_code)).toEqual(
        ROLE_CODES.filter((r) => roleDefaults(r).includes("servicing.log.write")).sort(),
      );
    });

    it("always gives the Global Admin every permission but the explicit-only ones", async () => {
      await db.execute(
        sql`DELETE FROM identity.role_permission WHERE role_code = 'global_admin' AND permission_code = 'billing.read'`,
      );
      await syncCatalog(db);
      const all = await rows(
        sql`SELECT permission_code FROM identity.role_permission WHERE role_code = 'global_admin' ORDER BY permission_code COLLATE "C"`,
      );
      expect(all.map((r) => r.permission_code)).toEqual(
        PERMISSION_CODES.filter((c) => !c.startsWith("payroll.")).sort(),
      );
    });
  });

  describe("actorForSession", () => {
    const lookup = (sessionToken: string) => ({ sessionToken, requestId: newId(), now });

    it("builds an actor with the role's defaults for a live session", async () => {
      const userId = await createUser(db, { role: "technician" });
      const token = await createSession(db, userId, hourLater);
      const actor = await actorForSession(db, lookup(token));
      expect(actor).toMatchObject({ kind: "user", userId, role: "technician", locale: "ro" });
      expect([...(actor?.permissions ?? [])].sort()).toEqual(
        [...roleDefaults("technician")].sort(),
      );
    });

    it("applies active grants and revokes, and ignores expired ones", async () => {
      const admin = await createUser(db, { role: "admin" });
      const userId = await createUser(db, { role: "accounting" });
      await addOverride(db, {
        userId,
        permission: "billing.period.reopen",
        effect: "grant",
        createdBy: admin,
      });
      await addOverride(db, {
        userId,
        permission: "register.fee.write",
        effect: "revoke",
        createdBy: admin,
      });
      await addOverride(db, {
        userId,
        permission: "admin.jobs.read",
        effect: "grant",
        createdBy: admin,
        expiresAt: hourEarlier,
      });
      const token = await createSession(db, userId, hourLater);
      const actor = await actorForSession(db, lookup(token));
      expect(actor?.permissions.has("billing.period.reopen")).toBe(true);
      expect(actor?.permissions.has("register.fee.write")).toBe(false);
      expect(actor?.permissions.has("admin.jobs.read")).toBe(false);
      expect(actor?.permissions.has("billing.read")).toBe(true);
    });

    it("gives no actor for an expired session, at the exact expiry too", async () => {
      const userId = await createUser(db);
      expect(
        await actorForSession(db, lookup(await createSession(db, userId, hourEarlier))),
      ).toBeNull();
      expect(await actorForSession(db, lookup(await createSession(db, userId, now)))).toBeNull();
    });

    it("gives no actor for a deactivated user, even with a live session", async () => {
      const userId = await createUser(db, { deactivatedAt: hourEarlier });
      const token = await createSession(db, userId, hourLater);
      expect(await actorForSession(db, lookup(token))).toBeNull();
    });

    it("gives no actor to a service account, which must use an API key", async () => {
      const userId = await createUser(db, { role: "admin" });
      await db.execute(
        sql`UPDATE identity."user" SET is_service_account = true WHERE id = ${userId}`,
      );
      const token = await createSession(db, userId, hourLater);
      expect(await actorForSession(db, lookup(token))).toBeNull();
    });

    it("gives no actor for an unknown, empty or oversized token", async () => {
      expect(await actorForSession(db, lookup("x".repeat(513)))).toBeNull();
      expect(await actorForSession(db, lookup("no-such-token"))).toBeNull();
      expect(await actorForSession(db, lookup(""))).toBeNull();
    });
  });

  it("refuses a phone number that is not E.164", async () => {
    await expect(
      db.execute(
        sql`INSERT INTO identity."user" (id, name, email, role_code, phone_number)
            VALUES (${newId()}, 'x', ${`${newId()}@t.local`}, 'technician', '069 123 456')`,
      ),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("treats emails case-insensitively (citext)", async () => {
    await createUser(db, { email: "Ion.Popescu@lift.md" });
    await expect(createUser(db, { email: "ion.popescu@LIFT.md" })).rejects.toMatchObject({
      cause: { code: "23505" },
    });
  });
});
