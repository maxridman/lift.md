import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  actorForSession,
  endUserSession,
  forgetTrustedDevices,
  listUserSessions,
} from "../../src/modules/identity";
import type { PermissionCode, UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * The user page's active sessions (Max 2026-12-29): the list, ending one
 * session, and "Sign out everywhere" sparing the admin's own session on their
 * own page.
 */
const CHROME_WINDOWS =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const MANAGE: PermissionCode[] = ["identity.user.manage"];
const HOUR = 3_600_000;

describeWithDb("active sessions on the user page", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  function actor(userId: string, permissions: PermissionCode[], sessionId?: string): UserActor {
    return {
      kind: "user",
      userId,
      role: "admin",
      permissions: new Set(permissions),
      requestId: newId(),
      ...(sessionId ? { sessionId } : {}),
    };
  }

  async function addSession(
    userId: string,
    options: { ua?: string; ip?: string; lastSeenAgoMs?: number; endsInMs?: number } = {},
  ): Promise<string> {
    const id = newId();
    const lastSeen = new Date(Date.now() - (options.lastSeenAgoMs ?? 0));
    const ends = new Date(Date.now() + (options.endsInMs ?? 7 * 24 * HOUR));
    await db.execute(sql`INSERT INTO identity.session
      (id, user_id, token, expires_at, ip_address, user_agent, created_at, updated_at)
      VALUES (${id}, ${userId}, ${newId()}, ${ends}, ${options.ip ?? null}, ${options.ua ?? null},
              ${lastSeen}, ${lastSeen})`);
    return id;
  }

  async function sessionIds(userId: string): Promise<string[]> {
    const { rows } = await db.execute<{ id: string }>(
      sql`SELECT id FROM identity.session WHERE user_id = ${userId} ORDER BY id`,
    );
    return rows.map((r) => r.id);
  }

  it("lists a user's live sessions with device, IP and end, marking the admin's own", async () => {
    const adminId = await createUser(db, { role: "admin" });
    const laptop = await addSession(adminId, { ua: CHROME_WINDOWS, ip: "185.12.1.7" });
    const phone = await addSession(adminId, { ua: SAFARI_IPHONE, lastSeenAgoMs: HOUR });
    // Past its end, and idle past the 12 h limit of an Admin: both left out.
    await addSession(adminId, { endsInMs: -1000 });
    await addSession(adminId, { lastSeenAgoMs: 13 * HOUR });

    const list = await listUserSessions(db, actor(adminId, MANAGE, laptop), { userId: adminId });

    expect(list.map((s) => s.id)).toEqual([laptop, phone]);
    expect(list[0]).toMatchObject({
      browser: "Chrome",
      os: "Windows",
      ipAddress: "185.12.1.7",
      current: true,
    });
    expect(list[1]).toMatchObject({ browser: "Safari", os: "iOS", current: false });
    // An Admin's session ends 12 h after its last request, before its 7-day end.
    const idleEnd = list[1]!.lastSeenAt.getTime() + 12 * HOUR;
    expect(Math.abs(list[1]!.endsAt.getTime() - idleEnd)).toBeLessThan(1000);
  });

  it("ends one session and writes an audit row", async () => {
    const userId = await createUser(db, { role: "accounting" });
    const keep = await addSession(userId);
    const gone = await addSession(userId);
    const adminId = await createUser(db, { role: "admin" });

    await endUserSession(db, actor(adminId, MANAGE), { userId, sessionId: gone });

    expect(await sessionIds(userId)).toEqual([keep]);
    const { rows } = await db.execute<{ after: { sessionId: string } }>(
      sql`SELECT after FROM audit.audit_log WHERE entity_id = ${userId}
            AND action = 'identity.session.ended'`,
    );
    expect(rows[0]?.after.sessionId).toBe(gone);
    await expect(
      endUserSession(db, actor(adminId, MANAGE), { userId, sessionId: gone }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("won't end another user's session through the wrong user id", async () => {
    const owner = await createUser(db, { role: "accounting" });
    const other = await createUser(db, { role: "accounting" });
    const sessionId = await addSession(owner);
    const adminId = await createUser(db, { role: "admin" });
    await expect(
      endUserSession(db, actor(adminId, MANAGE), { userId: other, sessionId }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await sessionIds(owner)).toEqual([sessionId]);
  });

  it("refuses to end the session the admin is using", async () => {
    const adminId = await createUser(db, { role: "admin" });
    const own = await addSession(adminId);
    await expect(
      endUserSession(db, actor(adminId, MANAGE, own), { userId: adminId, sessionId: own }),
    ).rejects.toMatchObject({ code: "current_session" });
  });

  it("needs identity.user.manage, and a plain admin can't end a Global Admin's session", async () => {
    const target = await createUser(db, { role: "global_admin" });
    const sessionId = await addSession(target);
    const someone = await createUser(db, { role: "technician" });
    await expect(
      listUserSessions(db, actor(someone, []), { userId: target }),
    ).rejects.toBeInstanceOf(Forbidden);
    await expect(
      endUserSession(db, actor(someone, []), { userId: target, sessionId }),
    ).rejects.toBeInstanceOf(Forbidden);
    const adminId = await createUser(db, { role: "admin" });
    await expect(
      endUserSession(db, actor(adminId, MANAGE), { userId: target, sessionId }),
    ).rejects.toMatchObject({ code: "role_locked" });
    expect(await sessionIds(target)).toEqual([sessionId]);
  });

  it("treats an upper-case id of the current session as the current session", async () => {
    const adminId = await createUser(db, { role: "admin" });
    const own = await addSession(adminId);
    await expect(
      endUserSession(db, actor(adminId, MANAGE, own), {
        userId: adminId.toUpperCase(),
        sessionId: own.toUpperCase(),
      }),
    ).rejects.toMatchObject({ code: "current_session" });
    expect(await sessionIds(adminId)).toEqual([own]);
  });

  it("puts the request's session on the actor", async () => {
    const adminId = await createUser(db, { role: "admin" });
    const own = await addSession(adminId);
    const { rows } = await db.execute<{ token: string }>(
      sql`SELECT token FROM identity.session WHERE id = ${own}`,
    );
    const found = await actorForSession(db, {
      sessionToken: rows[0]!.token,
      requestId: newId(),
      now: new Date(),
    });
    expect(found?.sessionId).toBe(own);
  });

  describe("Sign out everywhere", () => {
    it("keeps the admin's own session on their own page", async () => {
      const adminId = await createUser(db, { role: "admin" });
      const own = await addSession(adminId);
      await addSession(adminId);
      await addSession(adminId);

      await forgetTrustedDevices(db, actor(adminId, MANAGE, own), {
        userId: adminId,
        reason: "Phone lost",
      });

      expect(await sessionIds(adminId)).toEqual([own]);
    });

    it("still ends every session of another user", async () => {
      const userId = await createUser(db, { role: "accounting" });
      await addSession(userId);
      await addSession(userId);
      const adminId = await createUser(db, { role: "admin" });
      const own = await addSession(adminId);

      await forgetTrustedDevices(db, actor(adminId, MANAGE, own), {
        userId,
        reason: "Laptop lost",
      });

      expect(await sessionIds(userId)).toEqual([]);
      expect(await sessionIds(adminId)).toEqual([own]);
    });
  });
});
