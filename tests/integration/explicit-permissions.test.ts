import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { history } from "../../src/modules/audit";
import {
  actorForSession,
  createRole,
  getRole,
  getUser,
  listPermissionHolders,
  removePermissionOverride,
  setPermissionOverride,
  updateRole,
} from "../../src/modules/identity";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createSession, createUser as createUserRow } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * ADR-061 (amending ADR-045): payroll permissions are explicit-only. No role
 * holds them, the Global Admin included; a role manager grants them to someone
 * else; holders lists and the database follow the same rule.
 */
const PAYROLL = ["payroll.read", "payroll.write", "payroll.approve"] as const;

describeWithDb("explicit-only permissions", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let global: UserActor;
  let otherGlobalId: string;
  let admin: UserActor;
  let accountantId: string;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    global = await actorFor(await withPassword(await createUserRow(db, { role: "global_admin" })));
    otherGlobalId = await createUserRow(db, { role: "global_admin" });
    admin = await actorFor(await createUserRow(db, { role: "admin" }));
    accountantId = await createUserRow(db, { role: "accounting" });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  /** A user manager counts only once they can sign in (last_admin rule). */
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

  it("gives a Global Admin everything but payroll, and no role holds payroll", async () => {
    expect([...global.permissions].sort()).toEqual(
      PERMISSION_CODES.filter((c) => !c.startsWith("payroll.")).sort(),
    );
    const { rows } = await db.execute(
      sql`SELECT 1 FROM identity.role_permission WHERE permission_code LIKE 'payroll.%'`,
    );
    expect(rows).toHaveLength(0);
    const { rows: flags } = await db.execute<{ code: string }>(
      sql`SELECT code FROM identity.permission WHERE explicit_only AND sensitive ORDER BY code`,
    );
    expect(flags.map((r) => r.code)).toEqual(["payroll.approve", "payroll.read", "payroll.write"]);
  });

  it("refuses payroll in a role, in the service and in the database", async () => {
    await expect(
      createRole(db, global, {
        names: { ro: "Salarii", ru: "Зарплата", en: "Payroll" },
        sessionClass: "office",
        permissions: ["payroll.read"],
      }),
    ).rejects.toMatchObject({ code: "validation" });
    const accounting = await getRole(db, global, "accounting");
    await expect(
      updateRole(db, global, {
        code: "accounting",
        sessionClass: accounting.sessionClass,
        permissions: [...accounting.permissions, "payroll.read"],
      }),
    ).rejects.toMatchObject({ code: "validation" });
    await expect(
      db.execute(sql`INSERT INTO identity.role_permission (role_code, permission_code)
                     VALUES ('accounting', 'payroll.read')`),
    ).rejects.toMatchObject({ cause: { code: "23514" } });
  });

  it("lets only a role manager grant payroll, never to oneself, and never as a revoke", async () => {
    const grant = {
      userId: accountantId,
      permission: "payroll.read" as const,
      effect: "grant" as const,
    };
    await expect(setPermissionOverride(db, admin, grant)).rejects.toMatchObject({
      code: "explicit_only",
    });
    await expect(
      setPermissionOverride(db, global, { ...grant, userId: global.userId }),
    ).rejects.toMatchObject({ code: "self_change" });
    await expect(
      setPermissionOverride(db, global, { ...grant, effect: "revoke" }),
    ).rejects.toMatchObject({ code: "explicit_only" });

    await setPermissionOverride(db, global, { ...grant, reason: "Chief accountant" });
    const accountant = await actorFor(accountantId);
    expect(accountant.permissions.has("payroll.read")).toBe(true);
    expect(accountant.permissions.has("payroll.write")).toBe(false);
    const { rows } = await db.execute<{ after: { sensitive: boolean } }>(
      sql`SELECT after FROM audit.audit_log
           WHERE entity_id = ${accountantId} AND action = 'identity.permission.grant'`,
    );
    expect(rows[0]?.after.sensitive).toBe(true);
  });

  it("grants payroll to another Global Admin, whose other overrides stay refused", async () => {
    await setPermissionOverride(db, global, {
      userId: otherGlobalId,
      permission: "payroll.approve",
      effect: "grant",
    });
    const other = await actorFor(otherGlobalId);
    expect(other.permissions.has("payroll.approve")).toBe(true);
    expect(other.permissions.has("payroll.read")).toBe(false);
    await expect(
      setPermissionOverride(db, global, {
        userId: otherGlobalId,
        permission: "billing.read",
        effect: "revoke",
      }),
    ).rejects.toMatchObject({ code: "role_locked" });

    const detail = await getUser(db, global, otherGlobalId);
    expect(detail.roleDefaults).not.toContain("payroll.approve");
    expect(detail.effective).toContain("payroll.approve");
    expect(detail.effective).not.toContain("payroll.read");
  });

  it("lists as holders only the people granted it", async () => {
    const reader = await actorFor(accountantId);
    expect(await listPermissionHolders(db, reader, { permission: "payroll.read" })).toEqual([
      accountantId,
    ]);
    const approver = await actorFor(otherGlobalId);
    expect(await listPermissionHolders(db, approver, { permission: "payroll.approve" })).toEqual([
      otherGlobalId,
    ]);
    // Non-payroll codes still include every Global Admin.
    const holders = await listPermissionHolders(db, global, { permission: "billing.read" });
    expect(holders).toEqual(expect.arrayContaining([global.userId, otherGlobalId]));
  });

  it("takes payroll away when the grant is removed, by any user manager", async () => {
    await removePermissionOverride(db, admin, {
      userId: accountantId,
      permission: "payroll.read",
    });
    expect((await actorFor(accountantId)).permissions.has("payroll.read")).toBe(false);
    for (const code of PAYROLL) expect(global.permissions.has(code)).toBe(false);
  });

  it("keeps payroll history from audit readers without payroll.read", async () => {
    const accountant = await actorFor(accountantId);
    expect(accountant.permissions.has("audit.read")).toBe(true);
    for (const entityType of ["payroll_month", "payroll"]) {
      await expect(
        history(accountant, { entityType, entityId: "2027-01" }, db),
      ).rejects.toMatchObject({ code: "forbidden" });
    }
    await expect(
      history(
        accountant,
        {
          entityType: "user",
          entityId: accountantId,
          also: [{ entityType: "payroll_employee", entityIds: [newId()] }],
        },
        db,
      ),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(
      (await history(accountant, { entityType: "user", entityId: accountantId }, db)).items.length,
    ).toBeGreaterThan(0);
  });
});
