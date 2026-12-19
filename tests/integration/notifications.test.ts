import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  listMyNotifications,
  markNotificationsRead,
  notifyPermissionHolders,
} from "../../src/modules/notifications";
import { type PermissionCode, systemActor, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { addOverride, createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M2 phase 9: in-app notifications reach exactly the current holders of a
 * permission, and each user reads and clears only their own.
 */
describeWithDb("in-app notifications", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;

  function actor(userId: string, permissions: readonly PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "accounting",
      permissions: new Set(permissions),
      requestId: newId(),
    };
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("notifies holders by role, grant and Global Admin, not revoked or deactivated users", async () => {
    const accountant = await createUser(db, { role: "accounting" });
    const revoked = await createUser(db, { role: "accounting" });
    const granted = await createUser(db, { role: "technician" });
    const global = await createUser(db, { role: "global_admin" });
    const gone = await createUser(db, { role: "accounting", deactivatedAt: new Date() });
    const other = await createUser(db, { role: "technician" });
    await addOverride(db, {
      userId: revoked,
      permission: "billing.statement.generate",
      effect: "revoke",
      createdBy: global,
    });
    await addOverride(db, {
      userId: granted,
      permission: "billing.statement.generate",
      effect: "grant",
      createdBy: global,
    });
    await addOverride(db, {
      userId: other,
      permission: "billing.statement.generate",
      effect: "grant",
      createdBy: global,
      expiresAt: new Date(Date.now() - 60_000),
    });

    const worker = systemActor("worker:billing.refresh", ["billing.statement.generate"], {
      requestId: newId(),
    });
    const n = await notifyPermissionHolders(db, worker, {
      template: "billing.statements.stale",
      data: { month: "2026-03", count: 2 },
    });
    const { rows } = await db.execute<{ user_id: string }>(
      sql`SELECT user_id FROM notifications.notification ORDER BY user_id`,
    );
    const got = rows.map((r) => r.user_id);
    expect(got).toEqual([accountant, granted, global].sort());
    expect(n).toBe(3);
    expect(got).not.toContain(revoked);
    expect(got).not.toContain(gone);
    expect(got).not.toContain(other);

    // A caller can only reach holders of a permission it holds itself.
    const reader = systemActor("worker:x", ["billing.read"], { requestId: newId() });
    await expect(
      notifyPermissionHolders(db, reader, {
        template: "billing.statements.stale",
        data: { month: "2026-03", count: 1 },
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    // Unknown templates and extra data are refused.
    await expect(
      notifyPermissionHolders(db, worker, {
        template: "anything.else" as "billing.statements.stale",
        data: { month: "2026-03", count: 1 },
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      notifyPermissionHolders(db, worker, {
        template: "billing.statements.stale",
        data: { month: "2026-03", count: 1, secret: "x" } as { month: string; count: number },
      }),
    ).rejects.toBeTruthy();

    // Each user sees and clears only their own.
    const me = actor(accountant, ["identity.self.manage"]);
    const mine = await listMyNotifications(db, me);
    expect(mine.unread).toBe(1);
    expect(mine.items[0]).toMatchObject({
      template: "billing.statements.stale",
      data: { month: "2026-03", count: 2 },
      read: false,
    });
    const foreign = await listMyNotifications(db, actor(global, ["identity.self.manage"]));
    await expect(markNotificationsRead(db, me, { ids: [foreign.items[0]!.id] })).resolves.toEqual({
      marked: 0,
    });
    expect(await markNotificationsRead(db, me, {})).toEqual({ marked: 1 });
    expect((await listMyNotifications(db, me)).unread).toBe(0);
    expect((await listMyNotifications(db, actor(global, ["identity.self.manage"]))).unread).toBe(1);
    await expect(listMyNotifications(db, actor(accountant, []))).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("lists unread ones only for the bell, and pages through all of them (Max 2026-12-19)", async () => {
    const userId = await createUser(db, { role: "accounting" });
    const me = actor(userId, ["identity.self.manage"]);
    const base = Date.parse("2026-12-19T10:00:00Z");
    for (let i = 0; i < 5; i += 1) {
      await db.execute(sql`
        INSERT INTO notifications.notification (id, user_id, template, data, created_at, read_at)
        VALUES (${newId()}, ${userId}, 'billing.statements.stale',
                ${JSON.stringify({ month: "2026-03", count: i })}::jsonb,
                ${new Date(base + i * 60_000).toISOString()},
                ${i % 2 === 0 ? new Date(base + i * 60_000).toISOString() : null})`);
    }
    const bell = await listMyNotifications(db, me, { unreadOnly: true });
    expect(bell.items.map((n) => n.data.count)).toEqual([3, 1]);
    expect(bell.items.every((n) => !n.read)).toBe(true);
    expect(bell.unread).toBe(2);

    const first = await listMyNotifications(db, me, { limit: 2 });
    expect(first.items.map((n) => n.data.count)).toEqual([4, 3]);
    expect(first.nextCursor).not.toBeNull();
    const second = await listMyNotifications(db, me, { limit: 2, before: first.nextCursor! });
    expect(second.items.map((n) => n.data.count)).toEqual([2, 1]);
    const third = await listMyNotifications(db, me, { limit: 2, before: second.nextCursor! });
    expect(third.items.map((n) => n.data.count)).toEqual([0]);
    expect(third.nextCursor).toBeNull();
    // An edited cursor shows the first page.
    expect(
      (await listMyNotifications(db, me, { limit: 2, before: "x' OR 1=1" })).items.map(
        (n) => n.data.count,
      ),
    ).toEqual([4, 3]);
  });
});
