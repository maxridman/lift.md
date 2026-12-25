import { randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { clientAddressBook } from "../../src/composition";
import { createFakeGmail, type FakeGmail } from "../../src/integrations/gmail/fake";
import { getOwnEmail } from "../../src/modules/identity";
import {
  addInboxMember,
  changeThread,
  completeConnect,
  type ConnectDeps,
  getThread,
  listClientThreads,
  listInboxMailboxes,
  listThreads,
  MAILBOX_AUTHORIZED,
  runConnect,
  runModify,
  runSync,
  startConnect,
  THREAD_MODIFIED,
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

const mail = (from: string, subject: string, extra = "") =>
  `From: ${from}\r\nTo: x@lift.md\r\nSubject: ${subject}\r\nMessage-ID: <${newId()}@t>\r\n${extra}\r\nHello\r\n`;

/**
 * M9 phase 4 (ADR-065): reading mail and changing its Gmail state. A
 * personal mailbox is its owner's alone (others and the Global Admin get
 * 404 and never see its threads on a client page); a shared inbox is read
 * by its members; read, archive and trash reach Gmail through the outbox.
 */
describeWithDb("mail: reading threads", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let gmail: FakeGmail;
  let ana: UserActor;
  let ion: UserActor;
  let reader: UserActor;
  let admin: UserActor;
  let personal: string;
  let shared: string;
  let clientId: string;
  const box = createSecretBox(new Map([[1, randomBytes(32)]]));
  const worker = systemActor(
    "worker:mail.sync",
    ["mail.connect", "register.read", "mail.inbox.read"],
    {
      requestId: newId(),
    },
  );
  const OFFICE: PermissionCode[] = [
    "identity.self.manage",
    "mail.connect",
    "mail.client.read",
    "mail.inbox.read",
    "mail.inbox.work",
  ];

  const actor = (userId: string, permissions: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "sales",
    permissions: new Set(permissions),
    requestId: newId(),
  });

  async function connect(user: UserActor, input: Parameters<typeof startConnect>[3]) {
    const deps: ConnectDeps = {
      box,
      gateway: gmail,
      appUrl: "https://crm.lift.md",
      staff: { ownEmail: (d, c) => getOwnEmail(d as NodePgDatabase, c) },
    };
    const { mailboxId, url } = await startConnect(db, user, deps, input);
    const back = new URL(url);
    await completeConnect(db, user, deps, {
      state: back.searchParams.get("state")!,
      code: back.searchParams.get("code")!,
    });
    const { rows } = await db.execute<{ code_id: string }>(sql`
      SELECT payload->>'codeId' AS code_id FROM platform.outbox
       WHERE event_type = ${MAILBOX_AUTHORIZED} AND aggregate_id = ${mailboxId}
       ORDER BY occurred_at DESC LIMIT 1`);
    await runConnect(db, worker, { box, gateway: gmail }, { codeId: rows[0]!.code_id });
    return mailboxId;
  }

  const sync = async (mailboxId: string) => {
    for (let i = 0; i < 3; i++) {
      await runSync(
        db,
        worker,
        { box, gateway: gmail, addressBook: clientAddressBook },
        { mailboxId },
      );
    }
  };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    gmail = createFakeGmail();
    admin = actor(await createUser(db, { role: "admin", email: "boss@lift.md" }), PERMISSION_CODES);
    ana = actor(await createUser(db, { email: "ana@lift.md" }), OFFICE);
    ion = actor(await createUser(db, { email: "ion@lift.md" }), OFFICE);
    reader = actor(await createUser(db, { email: "eva@lift.md" }), [
      "mail.connect",
      "mail.inbox.read",
      "mail.client.read",
    ]);
    clientId = (
      await createClient(db, admin, {
        legalName: "Dacia 23",
        legalAddress: "Chișinău",
        email: "office@dacia23.md",
      })
    ).id;

    personal = await connect(ana, { kind: "personal" });
    shared = await connect(admin, { kind: "shared", address: "office@lift.md" });
    await addInboxMember(db, admin, {}, { mailboxId: shared, userId: ion.userId });
    await addInboxMember(db, admin, {}, { mailboxId: shared, userId: reader.userId });

    gmail.deliver("ana@lift.md", { raw: mail("office@dacia23.md", "Act de lucru") });
    gmail.deliver("ana@lift.md", { raw: mail("someone@dacia23.md", "Domain only") });
    gmail.deliver("ana@lift.md", { raw: mail("friend@gmail.com", "Private 50% off_now") });
    gmail.deliver("office@lift.md", { raw: mail("office@dacia23.md", "Lift oprit") });
    await sync(personal);
    await sync(shared);
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("lists each user's own mailbox and the shared inboxes they belong to, with unread counts", async () => {
    expect(await listInboxMailboxes(db, ana)).toEqual([
      expect.objectContaining({ id: personal, kind: "personal", unread: 3 }),
    ]);
    expect((await listInboxMailboxes(db, ion)).map((m) => m.id)).toEqual([shared]);
    // The Global Admin: no personal mailbox of their own, member of nothing.
    expect(await listInboxMailboxes(db, admin)).toEqual([]);
  });

  it("lists, searches and pages threads; matches by domain are marked", async () => {
    const { items, nextCursor } = await listThreads(db, ana, { mailboxId: personal });
    expect(items.map((t) => t.subject)).toEqual([
      "Private 50% off_now",
      "Domain only",
      "Act de lucru",
    ]);
    expect(nextCursor).toBeNull();
    const act = items.find((t) => t.subject === "Act de lucru")!;
    expect(act).toMatchObject({ clientIds: [clientId], domainOnly: false, unread: 1 });
    expect(items.find((t) => t.subject === "Domain only")).toMatchObject({
      clientIds: [clientId],
      domainOnly: true,
    });
    // Public providers never match.
    expect(items.find((t) => t.subject.startsWith("Private"))!.clientIds).toEqual([]);
    // LIKE wildcards are literal.
    expect((await listThreads(db, ana, { mailboxId: personal, q: "50%" })).items).toHaveLength(1);
    expect((await listThreads(db, ana, { mailboxId: personal, q: "%" })).items).toHaveLength(1);
    expect((await listThreads(db, ana, { mailboxId: personal, q: "dacia23" })).items).toHaveLength(
      2,
    );
  });

  it("keeps a personal mailbox from everyone else, the Global Admin included", async () => {
    const [t] = (await listThreads(db, ana, { mailboxId: personal })).items;
    for (const other of [ion, admin]) {
      await expect(listThreads(db, other, { mailboxId: personal })).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(getThread(db, other, { threadId: t!.id })).rejects.toMatchObject({
        code: "not_found",
      });
      await expect(
        changeThread(db, other, { threadId: t!.id, action: "read" }),
      ).rejects.toMatchObject({ code: "not_found" });
    }
    await expect(listThreads(db, admin, { mailboxId: shared })).rejects.toMatchObject({
      code: "not_found",
    });
  });

  it("shows a client's mail only from mailboxes the viewer already reads", async () => {
    expect((await listClientThreads(db, ana, { clientId })).map((t) => t.mailboxId).sort()).toEqual(
      [personal, personal].sort(),
    );
    expect((await listClientThreads(db, ion, { clientId })).map((t) => t.mailboxId)).toEqual([
      shared,
    ]);
    expect(await listClientThreads(db, admin, { clientId })).toEqual([]);
  });

  it("reads a thread with its people, and marks it read here and in Gmail", async () => {
    const { items } = await listThreads(db, ana, { mailboxId: personal, q: "Act de lucru" });
    const view = await getThread(db, ana, { threadId: items[0]!.id });
    expect(view.mailbox.kind).toBe("personal");
    expect(view.canWork).toBe(true);
    expect(view.messages[0]!.participants[0]).toEqual({
      role: "from",
      address: "office@dacia23.md",
      name: null,
    });

    expect(await changeThread(db, ana, { threadId: view.id, action: "read" })).toEqual({
      changed: 1,
    });
    expect(await changeThread(db, ana, { threadId: view.id, action: "read" })).toEqual({
      changed: 0,
    });
    const { rows } = await db.execute<{ payload: unknown; event_id: string }>(sql`
      SELECT payload, event_id FROM platform.outbox
       WHERE event_type = ${THREAD_MODIFIED} AND aggregate_id = ${view.id}`);
    expect(rows).toHaveLength(1);
    expect(await runModify(db, worker, { box, gateway: gmail }, rows[0]!.payload)).toBe("applied");
    const gmailId = (
      await db.execute<{ gmail_id: string }>(
        sql`SELECT gmail_id FROM mail.message WHERE thread_id = ${view.id}`,
      )
    ).rows[0]!.gmail_id;
    expect(gmail.labelsOf("ana@lift.md", gmailId)).toEqual(["INBOX"]);
    // The next sync reads Gmail's change back: nothing flips.
    await sync(personal);
    expect((await getThread(db, ana, { threadId: view.id })).messages[0]!.unread).toBe(false);
  });

  it("archives, trashes and restores, moving the thread between folders", async () => {
    const { items } = await listThreads(db, ana, { mailboxId: personal, q: "Domain only" });
    const id = items[0]!.id;
    const inFolder = async (folder: "inbox" | "archive" | "trash") =>
      (await listThreads(db, ana, { mailboxId: personal, folder })).items.some((t) => t.id === id);
    await changeThread(db, ana, { threadId: id, action: "archive" });
    expect([await inFolder("inbox"), await inFolder("archive")]).toEqual([false, true]);
    await changeThread(db, ana, { threadId: id, action: "trash" });
    expect([await inFolder("archive"), await inFolder("trash")]).toEqual([false, true]);
    await changeThread(db, ana, { threadId: id, action: "untrash" });
    expect([await inFolder("inbox"), await inFolder("trash")]).toEqual([true, false]);
    // A tampered cursor is refused as invalid input, not a database error.
    await expect(
      listThreads(db, ana, { mailboxId: personal, cursor: `1_${"-".repeat(36)}` }),
    ).rejects.toThrow();
    expect((await listThreads(db, ana, { mailboxId: personal, cursor: `-5_${id}` })).items).toEqual(
      [],
    );
  });

  it("lets shared-inbox members read, and only those with mail.inbox.work change", async () => {
    const { items } = await listThreads(db, reader, { mailboxId: shared });
    expect(items.map((t) => [t.subject, t.status])).toEqual([["Lift oprit", "open"]]);
    const view = await getThread(db, reader, { threadId: items[0]!.id });
    expect(view.canWork).toBe(false);
    await expect(
      changeThread(db, reader, { threadId: view.id, action: "read" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await changeThread(db, ion, { threadId: view.id, action: "read" })).toEqual({
      changed: 1,
    });
  });

  it("audits thread changes without subjects or addresses", async () => {
    const { rows } = await db.execute<{ action: string; after: unknown }>(sql`
      SELECT action, after FROM audit.audit_log WHERE entity_type = 'mail_thread'`);
    expect(rows.map((r) => r.action)).toEqual(
      expect.arrayContaining(["mail.thread.read", "mail.thread.archive", "mail.thread.trash"]),
    );
    expect(JSON.stringify(rows)).not.toMatch(/@|Act de lucru|Lift oprit/);
  });
});
