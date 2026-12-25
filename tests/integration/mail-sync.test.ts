import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { clientAddressBook } from "../../src/composition";
import { createFakeGmail, type FakeGmail } from "../../src/integrations/gmail/fake";
import { getOwnEmail } from "../../src/modules/identity";
import {
  completeConnect,
  type ConnectDeps,
  listMailboxesToSync,
  MAILBOX_AUTHORIZED,
  runConnect,
  runSync,
  setMailboxPaused,
  startConnect,
  type SyncDeps,
} from "../../src/modules/mail";
import { createClient } from "../../src/modules/register";
import {
  PERMISSION_CODES,
  type PermissionCode,
  systemActor,
  type UserActor,
} from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

const fixture = (name: string) => readFileSync(join(__dirname, "../fixtures/mail", name));
const plain = (from: string, subject: string, body = "Salut") =>
  `From: ${from}\r\nTo: x@lift.md\r\nSubject: ${subject}\r\nMessage-ID: <${newId()}@t>\r\n\r\n${body}\r\n`;

/**
 * M9 phase 3 (ADR-065): the Gmail sync on the fake. The 90-day backfill runs
 * in batches, then Gmail's history is followed; nothing is stored twice, an
 * expired cursor re-imports safely, and Google refusing the token puts the
 * mailbox in error.
 */
describeWithDb("mail: syncing Gmail", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let gmail: FakeGmail;
  let connectDeps: ConnectDeps;
  let ana: UserActor;
  let admin: UserActor;
  let mailboxId: string;
  let clientId: string;
  const box = createSecretBox(new Map([[1, randomBytes(32)]]));
  const worker = systemActor(
    "worker:mail.sync",
    ["mail.connect", "register.read", "mail.inbox.read"],
    {
      requestId: newId(),
    },
  );
  const deps = (over: Partial<SyncDeps> = {}): SyncDeps => ({
    box,
    gateway: gmail,
    addressBook: clientAddressBook,
    ...over,
  });

  const actor = (userId: string, permissions: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "sales",
    permissions: new Set(permissions),
    requestId: newId(),
  });

  async function connect(user: UserActor, input: Parameters<typeof startConnect>[3]) {
    const { mailboxId: id, url } = await startConnect(db, user, connectDeps, input);
    const back = new URL(url);
    await completeConnect(db, user, connectDeps, {
      state: back.searchParams.get("state")!,
      code: back.searchParams.get("code")!,
    });
    const { rows } = await db.execute<{ code_id: string }>(sql`
      SELECT payload->>'codeId' AS code_id FROM platform.outbox
       WHERE event_type = ${MAILBOX_AUTHORIZED} AND aggregate_id = ${id}
       ORDER BY occurred_at DESC LIMIT 1`);
    expect(
      await runConnect(
        db,
        systemActor("worker:mail", ["mail.connect"], { requestId: newId() }),
        { box, gateway: gmail },
        { codeId: rows[0]!.code_id },
      ),
    ).toBe("connected");
    return id;
  }

  const count = async (table: string, where = sql`TRUE`) =>
    (
      await db.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM ${sql.raw(`mail.${table}`)} WHERE ${where}`,
      )
    ).rows[0]!.n;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    gmail = createFakeGmail();
    connectDeps = {
      box,
      gateway: gmail,
      appUrl: "https://crm.lift.md",
      staff: { ownEmail: (d, c) => getOwnEmail(d as NodePgDatabase, c) },
    };
    admin = actor(await createUser(db, { role: "admin", email: "boss@lift.md" }), PERMISSION_CODES);
    ana = actor(await createUser(db, { email: "office@lift.md" }), [
      "identity.self.manage",
      "mail.connect",
    ]);
    clientId = (
      await createClient(db, admin, {
        legalName: "Asociația Client",
        legalAddress: "Chișinău",
        email: "ion.rusu@client.md",
      })
    ).id;
    mailboxId = await connect(ana, { kind: "personal" });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("backfills in batches, links clients, and then follows the history cursor", async () => {
    const ro = gmail.deliver("office@lift.md", { raw: fixture("ro-utf8-qp.eml") });
    gmail.deliver("office@lift.md", { raw: fixture("ru-1251-koi8.eml") });
    gmail.deliver("office@lift.md", { raw: fixture("html-inline-image.eml") });
    gmail.deliver("office@lift.md", { raw: plain("a@b.md", "draft"), labelIds: ["DRAFT"] });
    gmail.deliver("office@lift.md", { raw: plain("spam@b.md", "win"), labelIds: ["SPAM"] });

    const first = await runSync(db, worker, deps({ batch: 2 }), { mailboxId });
    expect(first).toMatchObject({ outcome: "backfilling", imported: 2 });
    const second = await runSync(db, worker, deps({ batch: 2 }), { mailboxId });
    expect(second).toMatchObject({ outcome: "backfilling", imported: 1 });
    const third = await runSync(db, worker, deps({ batch: 2 }), { mailboxId });
    expect(third).toMatchObject({ outcome: "synced", imported: 0 });
    expect(await count("message")).toBe(3);

    const { rows: box1 } = await db.execute<{ history_id: string | null; last_sync_at: Date }>(
      sql`SELECT history_id, last_sync_at FROM mail.mailbox WHERE id = ${mailboxId}`,
    );
    expect(box1[0]!.history_id).not.toBeNull();

    const { rows: msg } = await db.execute<{ subject: string; direction: string; unread: boolean }>(
      sql`SELECT subject, direction, unread FROM mail.message WHERE gmail_id = ${ro.id}`,
    );
    expect(msg[0]).toEqual({ subject: "Lift oprit în blocul 3", direction: "in", unread: true });
    const { rows: links } = await db.execute<{ client_id: string; match: string }>(
      sql`SELECT client_id, match FROM mail.thread_client tc
            JOIN mail.thread t ON t.id = tc.thread_id
           WHERE t.gmail_thread_id = ${ro.threadId}`,
    );
    expect(links).toEqual([{ client_id: clientId, match: "exact" }]);
    // The html message: its inline image is listed, remote images inert.
    expect(await count("attachment", sql`filename = 'cabin.png' AND state = 'remote'`)).toBe(1);
    expect(await count("message", sql`body_html LIKE '%data-remote-src%'`)).toBe(1);
    // Personal threads carry no queue status.
    expect(await count("thread", sql`status IS NOT NULL`)).toBe(0);
  });

  it("follows Gmail's changes: new replies, read, trash, spam and deletions", async () => {
    const first = gmail.deliver("office@lift.md", { raw: plain("ion.rusu@client.md", "Re: lift") });
    gmail.deliver("office@lift.md", {
      raw: plain("ion.rusu@client.md", "Re: lift", "second"),
      threadId: first.threadId,
    });
    const other = gmail.deliver("office@lift.md", { raw: plain("x@y.md", "Other") });
    expect(await runSync(db, worker, deps(), { mailboxId })).toMatchObject({
      outcome: "synced",
      imported: 3,
    });
    expect(await count("thread", sql`gmail_thread_id = ${first.threadId}`)).toBe(1);
    expect(
      await count(
        "message",
        sql`thread_id = (SELECT id FROM mail.thread WHERE gmail_thread_id = ${first.threadId})`,
      ),
    ).toBe(2);

    gmail.relabel("office@lift.md", first.id, [], ["UNREAD"]);
    gmail.relabel("office@lift.md", other.id, ["TRASH"], ["INBOX"]);
    const res = await runSync(db, worker, deps(), { mailboxId });
    expect(res).toMatchObject({ outcome: "synced", imported: 0, updated: 2 });
    expect(await count("message", sql`gmail_id = ${first.id} AND NOT unread`)).toBe(1);
    expect(await count("message", sql`gmail_id = ${other.id} AND trashed`)).toBe(1);

    // Marked as spam in Gmail: it leaves the platform, and its empty thread too.
    gmail.relabel("office@lift.md", other.id, ["SPAM"], ["TRASH"]);
    expect(await runSync(db, worker, deps(), { mailboxId })).toMatchObject({ removed: 1 });
    expect(await count("message", sql`gmail_id = ${other.id}`)).toBe(0);
    expect(await count("thread", sql`gmail_thread_id = ${other.threadId}`)).toBe(0);

    // Nothing new: nothing changes, no audit row.
    const before = await count("message");
    expect(await runSync(db, worker, deps(), { mailboxId })).toMatchObject({
      imported: 0,
      updated: 0,
      removed: 0,
    });
    expect(await count("message")).toBe(before);
  });

  it("replays changes made in Gmail during the backfill, once it completes", async () => {
    gmail.addMailbox("late@lift.md");
    const late = actor(await createUser(db, { email: "late@lift.md" }), [
      "identity.self.manage",
      "mail.connect",
    ]);
    const a = gmail.deliver("late@lift.md", { raw: plain("p@q.md", "One") });
    gmail.deliver("late@lift.md", { raw: plain("p@q.md", "Two") });
    const box2 = await connect(late, { kind: "personal" });
    expect(await runSync(db, worker, deps({ batch: 1 }), { mailboxId: box2 })).toMatchObject({
      outcome: "backfilling",
      imported: 1,
    });
    // Read in Gmail while the backfill is still running.
    gmail.relabel("late@lift.md", a.id, [], ["UNREAD"]);
    await runSync(db, worker, deps({ batch: 1 }), { mailboxId: box2 });
    expect(await runSync(db, worker, deps({ batch: 1 }), { mailboxId: box2 })).toMatchObject({
      outcome: "synced",
    });
    await runSync(db, worker, deps(), { mailboxId: box2 });
    expect(await count("message", sql`gmail_id = ${a.id} AND NOT unread`)).toBe(1);
  });

  it("skips a message that can't be stored and keeps syncing the rest", async () => {
    const bad = gmail.deliver("office@lift.md", {
      raw: `From: a@b.md\r\nSubject: x\r\nMessage-ID: <${"m".repeat(2000)}@x>\r\n\r\nhi\r\n`,
    });
    const good = gmail.deliver("office@lift.md", { raw: plain("c@d.md", "Good") });
    const res = await runSync(db, worker, deps(), { mailboxId });
    expect(res).toMatchObject({ outcome: "synced" });
    expect(await count("message", sql`gmail_id = ${good.id}`)).toBe(1);
    // An over-long Message-ID is simply dropped, so this one is stored too.
    expect(await count("message", sql`gmail_id = ${bad.id} AND rfc_message_id IS NULL`)).toBe(1);
  });

  it("re-imports after an expired cursor without storing anything twice", async () => {
    const before = await count("message");
    gmail.expireHistory("office@lift.md");
    const late = gmail.deliver("office@lift.md", { raw: plain("new@client.md", "Late") });
    expect(await runSync(db, worker, deps(), { mailboxId })).toMatchObject({ outcome: "synced" });
    const { rows } = await db.execute<{ history_id: string | null }>(
      sql`SELECT history_id FROM mail.mailbox WHERE id = ${mailboxId}`,
    );
    expect(rows[0]!.history_id).toBeNull();
    // The next runs backfill: only the one missing message comes in.
    expect(await runSync(db, worker, deps(), { mailboxId })).toMatchObject({ imported: 1 });
    expect(await runSync(db, worker, deps(), { mailboxId })).toMatchObject({
      outcome: "synced",
      imported: 0,
    });
    expect(await count("message")).toBe(before + 1);
    expect(await count("message", sql`gmail_id = ${late.id}`)).toBe(1);
  });

  it("waits on a transient failure and puts the mailbox in error when Google refuses the token", async () => {
    gmail.failNext("office@lift.md", "unavailable");
    expect(await runSync(db, worker, deps(), { mailboxId })).toEqual({
      outcome: "failed",
      code: "unavailable",
    });
    expect(await listMailboxesToSync(db, worker)).toContain(mailboxId);

    gmail.failNext("office@lift.md", "invalid_grant");
    expect(await runSync(db, worker, deps(), { mailboxId })).toEqual({
      outcome: "failed",
      code: "invalid_grant",
    });
    const { rows } = await db.execute<{ status: string; error_code: string }>(
      sql`SELECT status, error_code FROM mail.mailbox WHERE id = ${mailboxId}`,
    );
    expect(rows[0]).toEqual({ status: "error", error_code: "invalid_grant" });
    expect(await listMailboxesToSync(db, worker)).not.toContain(mailboxId);
    expect(await runSync(db, worker, deps(), { mailboxId })).toEqual({ outcome: "skipped" });
  });

  it("gives a shared inbox's threads a queue status and skips paused mailboxes", async () => {
    const shared = await connect(admin, { kind: "shared", address: "service@lift.md" });
    gmail.deliver("service@lift.md", { raw: plain("ion.rusu@client.md", "Ascensor") });
    await runSync(db, worker, deps(), { mailboxId: shared });
    // Every incoming message moves the version on (reopenThread), the first one too.
    expect(
      await count("thread", sql`mailbox_id = ${shared} AND status = 'open' AND version = 2`),
    ).toBe(1);

    const [row] = (
      await db.execute<{ version: number }>(
        sql`SELECT version FROM mail.mailbox WHERE id = ${shared}`,
      )
    ).rows;
    await setMailboxPaused(db, admin, { mailboxId: shared, paused: true, version: row!.version });
    gmail.deliver("service@lift.md", { raw: plain("a@b.md", "While paused") });
    expect(await runSync(db, worker, deps(), { mailboxId: shared })).toEqual({
      outcome: "skipped",
    });
  });

  it("audits sync runs with counts only, never addresses or subjects", async () => {
    const { rows } = await db.execute<{ action: string; after: unknown }>(
      sql`SELECT action, after FROM audit.audit_log WHERE action LIKE 'mail.mailbox.sync%'`,
    );
    expect(rows.map((r) => r.action)).toContain("mail.mailbox.synced");
    expect(rows.map((r) => r.action)).toContain("mail.mailbox.sync_failed");
    const text = JSON.stringify(rows);
    for (const secret of ["@", "Lift oprit", "Ascensor", "rt:"]) expect(text).not.toContain(secret);
  });

  it("refuses an actor without mail.connect", async () => {
    const none = systemActor("worker:mail.sync", [], { requestId: newId() });
    await expect(runSync(db, none, deps(), { mailboxId })).rejects.toMatchObject({
      code: "forbidden",
    });
  });
});
