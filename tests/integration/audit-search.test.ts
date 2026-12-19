import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { auditActors, recordAudit, searchAudit } from "../../src/modules/audit";
import { type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Administration > Audit (plan audit-log-page): the whole audit log in one
 * list, newest first, filtered by person, module, period and text.
 */
describeWithDb("audit log page", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;

  function actor(userId: string, permissions: readonly PermissionCode[]): UserActor {
    return {
      kind: "user",
      userId,
      role: "global_admin",
      permissions: new Set(permissions),
      requestId: newId(),
    };
  }

  async function row(
    userId: string | null,
    action: string,
    entityType: string,
    entityId: string,
    at: string,
    reason: string | null = null,
  ) {
    await db.execute(sql`
      INSERT INTO audit.audit_log (occurred_at, actor_type, actor_id, actor_label, action, entity_type, entity_id, reason)
      VALUES (${at}, ${userId ? "user" : "system"}, ${userId}, ${userId ? `user:${userId}` : "worker"},
              ${action}, ${entityType}, ${entityId}, ${reason})
    `);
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

  it("refuses without audit.read", async () => {
    const id = await createUser(db, { role: "technician" });
    await expect(searchAudit(actor(id, []), {}, db)).rejects.toMatchObject({ status: 403 });
    await expect(auditActors(actor(id, []), db)).rejects.toMatchObject({ status: 403 });
  });

  it("lists newest first", async () => {
    const who = await createUser(db, { role: "global_admin" });
    const me = actor(who, ["audit.read"]);
    for (let i = 0; i < 5; i++) {
      await row(who, "register.client.update", "client", `c-${i}`, `2026-12-1${i}T10:00:00Z`);
    }
    const first = await searchAudit(me, { actor: who, limit: 25 }, db);
    expect(first.items.map((r) => r.entityId)).toEqual(["c-4", "c-3", "c-2", "c-1", "c-0"]);
    expect(first.nextCursor).toBeNull();
  });

  it("pages 25 at a time without repeats", async () => {
    const who = await createUser(db, { role: "global_admin" });
    const me = actor(who, ["audit.read"]);
    for (let i = 0; i < 30; i++) {
      await row(who, "tasks.task.create", "task", `t-${i}`, "2026-12-01T10:00:00Z");
    }
    const one = await searchAudit(me, { actor: who, limit: 25 }, db);
    expect(one.items).toHaveLength(25);
    expect(one.nextCursor).not.toBeNull();
    const two = await searchAudit(me, { actor: who, limit: 25, cursor: one.nextCursor }, db);
    expect(two.items).toHaveLength(5);
    expect(two.nextCursor).toBeNull();
    const ids = new Set([...one.items, ...two.items].map((r) => r.entityId));
    expect(ids.size).toBe(30);
  });

  it("filters by module, period and text", async () => {
    const who = await createUser(db, { role: "global_admin" });
    const me = actor(who, ["audit.read"]);
    await row(
      who,
      "backups.dump.downloaded",
      "backup_dump",
      "lift/db/2026-12-19/x.sealed",
      "2026-12-19T18:32:00Z",
    );
    await row(
      who,
      "billing.statement.approve",
      "statement",
      "s-1",
      "2026-12-18T22:30:00Z",
      "checked 100%_ok",
    );
    await row(who, "billing.statement.approve", "statement", "s-2", "2026-12-17T10:00:00Z");

    const backups = await searchAudit(me, { actor: who, modules: ["backups"] }, db);
    expect(backups.items.map((r) => r.action)).toEqual(["backups.dump.downloaded"]);
    expect(backups.items[0]).toMatchObject({ actorId: who, entityType: "backup_dump" });

    // 18.12 22:30 UTC is 19.12 00:30 in Chisinau (UTC+2): a period of 19.12 holds both.
    const day = await searchAudit(me, { actor: who, from: "2026-12-19", to: "2026-12-19" }, db);
    expect(day.items.map((r) => r.entityId).sort()).toEqual(["lift/db/2026-12-19/x.sealed", "s-1"]);
    const open = await searchAudit(me, { actor: who, from: "2026-12-18" }, db);
    expect(open.items).toHaveLength(2);

    // LIKE wildcards are literal: "%" matches only a real percent sign.
    const text = await searchAudit(me, { actor: who, q: "100%_ok" }, db);
    expect(text.items.map((r) => r.entityId)).toEqual(["s-1"]);
    expect((await searchAudit(me, { actor: who, q: "%" }, db)).items).toHaveLength(1);
    expect((await searchAudit(me, { actor: who, q: "s-2" }, db)).items).toHaveLength(1);
  });

  it("filters to system entries", async () => {
    const who = await createUser(db, { role: "global_admin" });
    const me = actor(who, ["audit.read"]);
    const marker = `sys-${newId()}`;
    await row(null, "tenders.sync.run", "tender_sync", marker, "2026-12-19T05:00:00Z");
    const sys = await searchAudit(me, { actor: "system", q: marker }, db);
    expect(sys.items).toHaveLength(1);
    expect(sys.items[0]).toMatchObject({ actorId: null, actorType: "system" });
  });

  it("shows payroll entries only to payroll readers", async () => {
    const who = await createUser(db, { role: "global_admin" });
    await row(who, "payroll.month.approve", "payroll_month", "2026-11", "2026-12-05T10:00:00Z");
    await row(who, "identity.user.update", "payroll_employee", "e-1", "2026-12-05T10:00:00Z");
    await row(who, "identity.user.update", "user", "u-1", "2026-12-05T10:00:00Z");
    const plain = await searchAudit(actor(who, ["audit.read"]), { actor: who }, db);
    expect(plain.items.map((r) => r.entityId)).toEqual(["u-1"]);
    const payroll = await searchAudit(
      actor(who, ["audit.read", "payroll.read"]),
      { actor: who },
      db,
    );
    expect(payroll.items).toHaveLength(3);
  });

  it("shows personal mail and My Files entries only to the person who made them", async () => {
    const owner = await createUser(db, { role: "accounting" });
    const admin = await createUser(db, { role: "global_admin" });
    const marker = `priv-${newId()}`;
    await row(owner, "mail.thread.read", "mail_thread", `${marker}-1`, "2026-12-05T10:00:00Z");
    await row(owner, "mail.mailbox.connect", "mailbox", `${marker}-2`, "2026-12-05T10:00:00Z");
    await row(owner, "files.entry.add", "file_entry", `${marker}-3`, "2026-12-05T10:00:00Z");
    await row(owner, "mail.inbox.member_add", "mailbox", `${marker}-4`, "2026-12-05T10:00:00Z");
    const seenByAdmin = await searchAudit(actor(admin, ["audit.read"]), { q: marker }, db);
    expect(seenByAdmin.items.map((r) => r.entityId)).toEqual([`${marker}-4`]);
    const seenByOwner = await searchAudit(actor(owner, ["audit.read"]), { q: marker }, db);
    expect(seenByOwner.items).toHaveLength(4);
  });

  it("lists the people who appear in the log", async () => {
    const who = await createUser(db, { role: "global_admin" });
    await recordAudit(db, actor(who, ["audit.read"]), {
      action: "identity.user.update",
      entityType: "user",
      entityId: who,
    });
    const people = await auditActors(actor(who, ["audit.read"]), db);
    expect(people).toContain(who);
  });

  it("rejects malformed input", async () => {
    const who = await createUser(db, { role: "global_admin" });
    const me = actor(who, ["audit.read"]);
    // @ts-expect-error an unknown module is refused at runtime too
    await expect(searchAudit(me, { modules: ["nope"] }, db)).rejects.toThrow();
    await expect(searchAudit(me, { actor: "x' OR 1=1" }, db)).rejects.toThrow();
    await expect(searchAudit(me, { from: "2026-13-40" }, db)).rejects.toThrow();
  });
});
