import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  type ArchivedObject,
  type BackupArchive,
  backupDownloadUrl,
  listBackups,
} from "../../src/modules/backups";
import { type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * ADR-096: Administration > Backups. Only `backups.download` holders see the
 * archive; every download link is audited and announced to all holders.
 */
describeWithDb("backups page", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;

  const prefix = "lift/dev";
  const dumpKey = `${prefix}/db/2026-12-19/lift-2026-12-19-233000.dump.sealed`;
  const objects: ArchivedObject[] = [
    { key: dumpKey, size: 1_000, lastModified: new Date("2026-12-19T23:31:00Z") },
    {
      key: `${prefix}/db/2026-12-18/lift-2026-12-18-233000.dump.sealed`,
      size: 900,
      lastModified: new Date("2026-12-18T23:31:00Z"),
    },
    { key: `${prefix}/files/x/y.pdf.sealed`, size: 5, lastModified: new Date() },
  ];
  const archive: BackupArchive = {
    prefix,
    listDumps: async () => objects,
    downloadUrl: async (key) => `https://r2.example/${key}?sig=1`,
  };

  function actor(userId: string, permissions: readonly PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "global_admin",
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

  it("lists dumps newest first and flags a missed night", async () => {
    const admin = await createUser(db, { role: "global_admin" });
    const me = actor(admin, ["backups.download"]);
    const fresh = await listBackups(me, archive, new Date("2026-12-20T08:00:00Z"));
    expect(fresh).toMatchObject({ configured: true, reachable: true, stale: false });
    expect(fresh.configured && fresh.reachable && fresh.dumps.map((d) => d.date)).toEqual([
      "2026-12-19",
      "2026-12-18",
    ]);
    const late = await listBackups(me, archive, new Date("2026-12-21T08:00:00Z"));
    expect(late).toMatchObject({ stale: true });
    expect(await listBackups(me, null)).toEqual({ configured: false });
    const down: BackupArchive = {
      ...archive,
      listDumps: async () => {
        throw new Error("R2 unavailable");
      },
    };
    expect(await listBackups(me, down)).toEqual({ configured: true, reachable: false });
  });

  it("refuses anyone without backups.download", async () => {
    const admin = await createUser(db, { role: "admin" });
    const me = actor(admin, ["identity.self.manage"]);
    await expect(listBackups(me, archive)).rejects.toMatchObject({ code: "forbidden" });
    await expect(backupDownloadUrl(db, me, archive, { key: dumpKey })).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("audits each download and tells every holder", async () => {
    const admin = await createUser(db, { role: "global_admin" });
    const other = await createUser(db, { role: "global_admin" });
    const url = await backupDownloadUrl(db, actor(admin, ["backups.download"]), archive, {
      key: dumpKey,
    });
    expect(url).toBe(`https://r2.example/${dumpKey}?sig=1`);
    const audit = await db.execute<{ action: string; actor_id: string }>(
      sql`SELECT action, actor_id FROM audit.audit_log WHERE entity_id = ${dumpKey}`,
    );
    expect(audit.rows).toEqual([{ action: "backups.dump.downloaded", actor_id: admin }]);
    const notes = await db.execute<{ user_id: string; data: { date: string } }>(
      sql`SELECT user_id, data FROM notifications.notification
          WHERE template = 'backups.dump.downloaded'`,
    );
    const users = notes.rows.map((r) => r.user_id);
    expect(users).toContain(admin);
    expect(users).toContain(other);
    expect(notes.rows[0]!.data).toEqual({ date: "2026-12-19" });
  });

  it("gives no link to anything that is not a listed dump", async () => {
    const admin = await createUser(db, { role: "global_admin" });
    const me = actor(admin, ["backups.download"]);
    for (const key of [
      `${prefix}/files/x/y.pdf.sealed`,
      `${prefix}/db/2026-12-17/lift-2026-12-17-233000.dump.sealed`,
      `other/db/2026-12-19/lift-2026-12-19-233000.dump.sealed`,
      `${prefix}/db/../../secret`,
      "",
    ]) {
      await expect(backupDownloadUrl(db, me, archive, { key })).rejects.toBeTruthy();
    }
    await expect(backupDownloadUrl(db, me, null, { key: dumpKey })).rejects.toMatchObject({
      code: "not_found",
    });
  });
});
