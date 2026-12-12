import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  actorForSession,
  createAuth,
  createRole,
  createUser,
  deleteRole,
  getRole,
  listRoles,
  setUserRole,
  updateRole,
} from "../../src/modules/identity";
import { type Auth } from "../../src/modules/identity/auth/config";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createSession, createUser as createUserRow } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * ADR-045: the Global Admin creates roles and edits any role's permissions,
 * except its own role and the Global Admin role; changes are audited and
 * reach users' permissions at once.
 */
const APP_URL = "http://localhost:3000";
const box = createSecretBox(new Map([[1, randomBytes(32)]]));
const deps = { box, appUrl: APP_URL };
const names = { ro: "Dispecer", ru: "Диспетчер", en: "Dispatcher" };

describeWithDb("custom roles", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let auth: Auth;
  let global: UserActor;
  let admin: UserActor;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    auth = createAuth({ db, secret: randomBytes(32).toString("hex"), appUrl: APP_URL, box });
    global = await actorFor(await withPassword(await createUserRow(db, { role: "global_admin" })));
    admin = await actorFor(await withPassword(await createUserRow(db, { role: "admin" })));
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function withPassword(userId: string): Promise<string> {
    await db.execute(sql`INSERT INTO identity.account
        (id, account_id, provider_id, user_id, password, created_at, updated_at)
      VALUES (gen_random_uuid(), ${userId}, 'credential', ${userId}, 'x', now(), now())`);
    return userId;
  }

  async function actorFor(userId: string): Promise<UserActor> {
    const token = await createSession(db, userId, new Date(Date.now() + 86_400_000), new Date());
    const actor = await actorForSession(db, {
      sessionToken: token,
      requestId: newId(),
      now: new Date(),
    });
    if (!actor) throw new Error("no actor");
    return actor;
  }

  it("gives the Global Admin every permission, role management included", () => {
    expect([...global.permissions].sort()).toEqual([...PERMISSION_CODES].sort());
    expect(admin.permissions.has("identity.role.manage")).toBe(false);
  });

  it("lets only role managers change roles", async () => {
    await expect(
      createRole(db, admin, { names, sessionClass: "office", permissions: [] }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect((await listRoles(db, admin)).length).toBeGreaterThanOrEqual(11);
  });

  it("creates a custom role with the base permissions, audited, and users can hold it", async () => {
    const code = await createRole(db, global, {
      names,
      sessionClass: "field",
      permissions: ["servicing.read", "servicing.log.write"],
    });
    expect(code).toMatch(/^custom_[a-z]{10}$/);
    const role = await getRole(db, global, code);
    expect(role).toMatchObject({ isBuiltin: false, locked: false, sessionClass: "field", names });
    expect(role.permissions.sort()).toEqual(
      ["identity.self.manage", "register.read", "servicing.log.write", "servicing.read"].sort(),
    );
    const { rows } = await db.execute(
      sql`SELECT 1 FROM audit.audit_log WHERE entity_id = ${code} AND action = 'identity.role.create'`,
    );
    expect(rows).toHaveLength(1);

    const { userId } = await createUser(
      db,
      auth,
      global,
      { name: "Dan", email: `${newId()}@lift.local`, role: code },
      deps,
    );
    const dan = await actorFor(userId);
    expect(dan.permissions.has("servicing.log.write")).toBe(true);

    // An edit reaches the holder's next request.
    await updateRole(db, global, {
      code,
      names: { ...names, en: "Dispatch" },
      sessionClass: "office",
      permissions: ["servicing.read"],
    });
    const later = await actorFor(userId);
    expect(later.permissions.has("servicing.log.write")).toBe(false);
    expect((await getRole(db, global, code)).names?.en).toBe("Dispatch");

    await expect(deleteRole(db, global, { code })).rejects.toMatchObject({ code: "role_in_use" });
  });

  it("edits a built-in role's permissions and keeps its translated name", async () => {
    await updateRole(db, global, {
      code: "sales",
      names: { ro: "x", ru: "x", en: "x" },
      sessionClass: "office",
      permissions: ["register.client.write", "billing.read"],
    });
    const sales = await getRole(db, global, "sales");
    expect(sales.names).toBeNull();
    expect(sales.permissions).toContain("billing.read");
    await expect(deleteRole(db, global, { code: "sales" })).rejects.toMatchObject({
      code: "role_builtin",
    });
  });

  it("refuses to edit the Global Admin role or the editor's own role", async () => {
    await expect(
      updateRole(db, global, { code: "global_admin", sessionClass: "office", permissions: [] }),
    ).rejects.toMatchObject({ code: "role_locked" });
    const helper = await actorFor(await withPassword(await createUserRow(db, { role: "admin" })));
    const withGrant = {
      ...helper,
      permissions: new Set([...helper.permissions, "identity.role.manage" as const]),
    };
    await expect(
      updateRole(db, withGrant, { code: "admin", sessionClass: "office", permissions: [] }),
    ).rejects.toMatchObject({ code: "self_change" });
  });

  it("refuses a change that leaves nobody able to manage users", async () => {
    // Deactivate the Global Admin's peers so only admins hold identity.user.manage by role.
    await db.execute(
      sql`UPDATE identity."user" SET role_code = 'sales' WHERE role_code = 'global_admin' AND id <> ${global.userId}`,
    );
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${global.userId}`,
    );
    try {
      await expect(
        updateRole(db, global, { code: "admin", sessionClass: "office_idle", permissions: [] }),
      ).rejects.toMatchObject({ code: "last_admin" });
    } finally {
      await db.execute(
        sql`UPDATE identity."user" SET deactivated_at = NULL WHERE id = ${global.userId}`,
      );
    }
  });

  it("refuses an unknown role for a user", async () => {
    const { userId } = await createUser(
      db,
      auth,
      global,
      { name: "Eva", email: `${newId()}@lift.local`, role: "sales" },
      deps,
    );
    await expect(setUserRole(db, global, { userId, role: "no_such_role" })).rejects.toMatchObject({
      code: "unknown_role",
    });
  });

  it("deletes a custom role nobody holds", async () => {
    const code = await createRole(db, global, { names, sessionClass: "office", permissions: [] });
    await deleteRole(db, global, { code });
    await expect(getRole(db, global, code)).rejects.toMatchObject({ code: "not_found" });
  });
});
