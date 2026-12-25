import { sql } from "drizzle-orm";

import { createFromMail, mailOrigins, threadLinks } from "../../src/app/[locale]/(app)/mail/_lib";
import {
  addInboxMember,
  assignThread,
  changeThread,
  closeThread,
  getThread,
  linkCreatedItem,
  linkThreadClient,
  listInboxMailboxes,
  listItemThreads,
  listThreadAssignees,
  listThreadLinks,
  listThreads,
  removeInboxMember,
  THREAD_MODIFIED,
  unlinkThreadClient,
} from "../../src/modules/mail";
import { describeNotice } from "../../src/modules/notifications";
import { createRequest } from "../../src/modules/procurement";
import { createClient } from "../../src/modules/register";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { describeWithDb } from "./db";
import { createMailWorld, type MailWorld } from "./mail-world";

const mail = (from: string, subject: string, extra = "") =>
  `From: ${from}\r\nTo: service@lift.md\r\nSubject: ${subject}\r\nMessage-ID: <${newId()}@t>\r\n${extra}\r\nHello\r\n`;

/**
 * M9 phase 5 (ADR-065): a shared inbox as a queue. New mail is open; a member
 * gives it to a member; closing archives it in Gmail and a new answer brings
 * it back; bells go to whoever has it, else to the members. Clients are linked
 * by hand, and what is made from a conversation is linked both ways.
 */
describeWithDb("mail: the shared inbox queue", () => {
  let w: MailWorld;
  let admin: UserActor;
  let ana: UserActor;
  let ion: UserActor;
  let reader: UserActor;
  let outsider: UserActor;
  let shared: string;
  let personal: string;
  const OFFICE: PermissionCode[] = [
    "identity.self.manage",
    "mail.connect",
    "mail.inbox.read",
    "mail.inbox.work",
    "register.read",
  ];

  beforeAll(async () => {
    w = await createMailWorld();
    admin = w.actor(
      await createUser(w.db, { role: "admin", email: "boss@lift.md" }),
      PERMISSION_CODES,
    );
    ana = w.actor(await createUser(w.db, { role: "admin", email: "ana@lift.md" }), OFFICE);
    ion = w.actor(await createUser(w.db, { role: "admin", email: "ion@lift.md" }), OFFICE);
    reader = w.actor(await createUser(w.db, { role: "admin", email: "reader@lift.md" }), [
      "mail.inbox.read",
    ]);
    outsider = w.actor(await createUser(w.db, { role: "admin", email: "out@lift.md" }), OFFICE);
    w.gmail.addMailbox("service@lift.md");
    shared = await w.connect(admin, { kind: "shared", address: "service@lift.md" });
    personal = await w.connect(ana, { kind: "personal" });
    for (const u of [ana, ion, reader]) {
      await addInboxMember(w.db, admin, {}, { mailboxId: shared, userId: u.userId });
    }
    w.gmail.deliver("service@lift.md", { raw: mail("old@x.md", "Filed long ago"), labelIds: [] });
    await w.sync(shared);
    await w.sync(personal);
  });

  afterAll(() => w?.close());

  const deliver = (subject: string, threadId?: string) =>
    w.gmail.deliver("service@lift.md", { raw: mail("client@x.md", subject), threadId });
  const arrive = async (subject: string) => {
    const sent = deliver(subject);
    await w.sync(shared);
    const { items } = await listThreads(w.db, ana, {
      mailboxId: shared,
      folder: "open",
      q: subject,
    });
    return { id: items[0]!.id, gmailThreadId: sent.threadId, gmailId: sent.id };
  };
  const bells = async (userId: string) =>
    (
      await w.db.execute<{ template: string; data: Record<string, unknown> }>(sql`
        SELECT template, data FROM notifications.notification
         WHERE user_id = ${userId} ORDER BY created_at, id`)
    ).rows;
  /** Where each stored bell takes its reader, as the bell's list shows it. */
  const bellLinks = async (userId: string) =>
    (await bells(userId)).map((b) => describeNotice(b.template, b.data, (key) => key, "en").href);
  const folder = async (f: "open" | "assigned" | "done") =>
    (await listThreads(w.db, ana, { mailboxId: shared, folder: f })).items.map((i) => i.subject);
  const view = (id: string) => getThread(w.db, ana, { threadId: id });

  it("copies old filed mail as done, without ringing anyone", async () => {
    expect(await folder("done")).toEqual(["Filed long ago"]);
    expect(await folder("open")).toEqual([]);
    expect(await bells(ana.userId)).toEqual([]);
  });

  it("opens new mail and tells the members once, without its subject", async () => {
    deliver("First");
    deliver("Second");
    await w.sync(shared);
    expect((await folder("open")).sort()).toEqual(["First", "Second"]);
    const expected = [{ template: "mail.inbox.received", data: { mailboxId: shared, count: 2 } }];
    for (const u of [ana, ion, reader]) expect(await bells(u.userId)).toEqual(expected);
    expect(await bells(outsider.userId)).toEqual([]);
    expect(await bellLinks(ana.userId)).toEqual([`/mail?mailbox=${shared}`]);
    const box = (await listInboxMailboxes(w.db, ana)).find((b) => b.id === shared);
    expect(box?.open).toBe(2);
  });

  it("gives a conversation to a member and rings only them", async () => {
    const t = await arrive("Assign me");
    const { version } = await view(t.id);
    await assignThread(w.db, ana, { threadId: t.id, version, assigneeId: ion.userId });
    expect(await view(t.id)).toMatchObject({
      status: "assigned",
      assigneeId: ion.userId,
      version: version + 1,
    });
    expect((await bells(ion.userId)).at(-1)).toEqual({
      template: "mail.thread.assigned",
      data: { threadId: t.id },
    });
    // A page opened before an answer came can't close it unseen.
    const seen = (await view(t.id)).version;
    // An answer rings whoever has it, not everyone.
    const before = (await bells(ana.userId)).length;
    deliver("Assign me", t.gmailThreadId);
    await w.sync(shared);
    expect((await bells(ion.userId)).at(-1)?.template).toBe("mail.thread.answered");
    const opened = `/mail/threads/${t.id}`;
    expect((await bellLinks(ion.userId)).slice(-2)).toEqual([opened, opened]);
    expect(await bells(ana.userId)).toHaveLength(before);
    await expect(
      closeThread(w.db, ana, { threadId: t.id, version: seen, closed: true }),
    ).rejects.toMatchObject({ code: "stale_mail_thread" });
    // Taking one yourself rings nobody.
    const own = await arrive("Mine");
    const count = (await bells(ana.userId)).length;
    await assignThread(w.db, ana, {
      threadId: own.id,
      version: (await view(own.id)).version,
      assigneeId: ana.userId,
    });
    expect(await bells(ana.userId)).toHaveLength(count);
  });

  it("refuses non-members, readers, outsiders, a stale page and a personal mailbox", async () => {
    const t = await arrive("Guarded");
    const { version } = await view(t.id);
    const to = (assigneeId: string | null, v = version) => ({
      threadId: t.id,
      version: v,
      assigneeId,
    });
    await expect(assignThread(w.db, ana, to(outsider.userId))).rejects.toMatchObject({
      code: "not_inbox_member",
    });
    await expect(assignThread(w.db, ana, to(ion.userId, version + 1))).rejects.toMatchObject({
      code: "stale_mail_thread",
    });
    await expect(assignThread(w.db, reader, to(ion.userId))).rejects.toMatchObject({ status: 403 });
    await expect(assignThread(w.db, outsider, to(ana.userId))).rejects.toMatchObject({
      status: 404,
    });
    // The Global Admin manages the inbox but is not a member of it.
    await expect(
      closeThread(w.db, admin, { threadId: t.id, version, closed: true }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      changeThread(w.db, ana, { threadId: t.id, action: "archive" }),
    ).rejects.toMatchObject({ code: "mail_thread_queued" });

    w.gmail.deliver("ana@lift.md", { raw: mail("a@b.md", "Private") });
    await w.sync(personal);
    const own = (await listThreads(w.db, ana, { mailboxId: personal, folder: "inbox" })).items[0]!;
    expect(own.status).toBeNull();
    await expect(
      closeThread(w.db, ana, { threadId: own.id, version: 1, closed: true }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await bells(ana.userId)).not.toContainEqual(
      expect.objectContaining({ data: expect.objectContaining({ mailboxId: personal }) }),
    );
  });

  it("closes into Gmail's archive, reopens by hand, and by a new answer", async () => {
    const t = await arrive("Close me");
    await assignThread(w.db, ana, {
      threadId: t.id,
      version: (await view(t.id)).version,
      assigneeId: ion.userId,
    });
    await closeThread(w.db, ana, {
      threadId: t.id,
      version: (await view(t.id)).version,
      closed: true,
    });
    expect(await folder("done")).toContain("Close me");
    expect((await w.events(THREAD_MODIFIED)).at(-1)).toMatchObject({ remove: ["INBOX"] });
    await expect(
      assignThread(w.db, ana, {
        threadId: t.id,
        version: (await view(t.id)).version,
        assigneeId: ana.userId,
      }),
    ).rejects.toMatchObject({ code: "mail_thread_closed" });

    await closeThread(w.db, ana, {
      threadId: t.id,
      version: (await view(t.id)).version,
      closed: false,
    });
    expect(await view(t.id)).toMatchObject({ status: "assigned", assigneeId: ion.userId });
    expect((await w.events(THREAD_MODIFIED)).at(-1)).toMatchObject({ add: ["INBOX"] });

    await closeThread(w.db, ana, {
      threadId: t.id,
      version: (await view(t.id)).version,
      closed: true,
    });
    deliver("Close me", t.gmailThreadId);
    await w.sync(shared);
    expect(await view(t.id)).toMatchObject({
      status: "assigned",
      assigneeId: ion.userId,
    });
  });

  it("gives back what a removed member had", async () => {
    const t = await arrive("Left behind");
    const closed = await arrive("Left closed");
    for (const { id } of [t, closed]) {
      await assignThread(w.db, ana, {
        threadId: id,
        version: (await view(id)).version,
        assigneeId: ion.userId,
      });
    }
    await closeThread(w.db, ana, {
      threadId: closed.id,
      version: (await view(closed.id)).version,
      closed: true,
    });
    await removeInboxMember(w.db, admin, { mailboxId: shared, userId: ion.userId });
    expect(await view(t.id)).toMatchObject({ status: "open", assigneeId: null });
    expect(await view(closed.id)).toMatchObject({ status: "done", assigneeId: null });
    expect(await listThreadAssignees(w.db, ana, { mailboxId: shared })).not.toContain(ion.userId);
    await addInboxMember(w.db, admin, {}, { mailboxId: shared, userId: ion.userId });
  });

  it("tells the members when whoever has it no longer works here", async () => {
    const t = await arrive("Orphan");
    const gone = w.actor(await createUser(w.db, { role: "admin", email: "gone@lift.md" }), OFFICE);
    await addInboxMember(w.db, admin, {}, { mailboxId: shared, userId: gone.userId });
    await assignThread(w.db, ana, {
      threadId: t.id,
      version: (await view(t.id)).version,
      assigneeId: gone.userId,
    });
    await w.db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE id = ${gone.userId}`,
    );
    const other = await arrive("Not theirs");
    await expect(
      assignThread(w.db, ana, {
        threadId: other.id,
        version: (await view(other.id)).version,
        assigneeId: gone.userId,
      }),
    ).rejects.toMatchObject({ code: "not_inbox_member" });
    const before = (await bells(ana.userId)).length;
    deliver("Orphan", t.gmailThreadId);
    await w.sync(shared);
    expect((await bells(ana.userId)).slice(before)).toEqual([
      { template: "mail.inbox.received", data: { mailboxId: shared, count: 1 } },
    ]);
  });

  it("links a client by hand, confirms a guess, and never removes an exact match", async () => {
    const create = (legalName: string, email?: string) =>
      createClient(w.db, admin, { legalName, legalAddress: "Chișinău", email });
    const manual = await create("Manual SRL");
    const exact = await create("Exact SRL", "ion@exact.md");
    w.gmail.deliver("service@lift.md", { raw: mail("ion@exact.md", "Linked") });
    await w.sync(shared);
    const id = (await listThreads(w.db, ana, { mailboxId: shared, folder: "open", q: "Linked" }))
      .items[0]!.id;
    await linkThreadClient(w.db, ana, { threadId: id, clientId: manual.id });
    await linkThreadClient(w.db, ana, { threadId: id, clientId: manual.id });
    expect((await view(id)).clients).toEqual(
      expect.arrayContaining([
        { clientId: exact.id, match: "exact" },
        { clientId: manual.id, match: "manual" },
      ]),
    );
    await unlinkThreadClient(w.db, ana, { threadId: id, clientId: manual.id });
    await unlinkThreadClient(w.db, ana, { threadId: id, clientId: exact.id });
    expect((await view(id)).clients).toEqual([{ clientId: exact.id, match: "exact" }]);
    await expect(
      linkThreadClient(w.db, ana, { threadId: id, clientId: newId() }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      linkThreadClient(w.db, reader, { threadId: id, clientId: manual.id }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("keeps a wrong domain guess off after the next message", async () => {
    const guess = await createClient(w.db, admin, {
      legalName: "Guess SRL",
      legalAddress: "Chișinău",
      email: "office@guess.md",
    });
    const send = (threadId?: string) =>
      w.gmail.deliver("service@lift.md", { raw: mail("someone@guess.md", "Guessed"), threadId });
    const first = send();
    await w.sync(shared);
    const id = (await listThreads(w.db, ana, { mailboxId: shared, folder: "open", q: "Guessed" }))
      .items[0]!.id;
    expect((await view(id)).clients).toEqual([{ clientId: guess.id, match: "domain" }]);
    await unlinkThreadClient(w.db, ana, { threadId: id, clientId: guess.id });
    send(first.threadId);
    await w.sync(shared);
    expect((await view(id)).clients).toEqual([]);
    expect(
      (await listThreads(w.db, ana, { mailboxId: shared, folder: "open", q: "Guessed" })).items[0],
    ).toMatchObject({ messages: 2, clientIds: [], domainOnly: false });
    await linkThreadClient(w.db, ana, { threadId: id, clientId: guess.id });
    expect((await view(id)).clients).toEqual([{ clientId: guess.id, match: "manual" }]);
  });

  it("links what was made from a conversation, and shows its origin to readers only", async () => {
    const t = await arrive("Make a task");
    const entityId = newId();
    const item = { entityType: "project_task", entityId } as const;
    await linkCreatedItem(w.db, ana, { threadId: t.id, ...item });
    expect(await listThreadLinks(w.db, reader, { threadId: t.id })).toEqual([item]);
    const of = (u: UserActor) =>
      listItemThreads(w.db, u, { entityType: "project_task", entityIds: [entityId] });
    expect(await of(ana)).toEqual([{ entityId, threadId: t.id, subject: "Make a task" }]);
    expect(await of(outsider)).toEqual([]);
    await expect(listThreadLinks(w.db, outsider, { threadId: t.id })).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      linkCreatedItem(w.db, reader, { threadId: t.id, ...item, entityId: newId() }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("makes a purchase request together with its link, or neither", async () => {
    const t = await arrive("Need parts");
    const buyer = (u: UserActor) =>
      w.actor(u.userId, [...u.permissions, "procurement.request.create", "procurement.read"]);
    const make = (u: UserActor) =>
      createFromMail(w.db, u, t.id, "purchase_request", (tx) =>
        createRequest(tx, u, {
          origin: "manual",
          lines: [{ name: "Buton", quantity: "2", unit: "buc" }],
        }),
      );
    const requests = async () =>
      (
        await w.db.execute<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM procurement.purchase_request`,
        )
      ).rows[0]!.n;
    await expect(make(buyer(outsider))).rejects.toMatchObject({ status: 404 });
    expect(await requests()).toBe(0);
    const { id, number } = await make(buyer(ana));
    expect(await requests()).toBe(1);
    expect(await threadLinks(w.db, buyer(ana), t.id)).toEqual([
      {
        type: "purchase_request",
        id,
        label: number,
        href: `/procurement/requests/${id}`,
      },
    ]);
    // A reader without procurement rights sees that something was made, not what.
    expect(await threadLinks(w.db, reader, t.id)).toEqual([
      { type: "purchase_request", id, label: null, href: null },
    ]);
    expect((await mailOrigins(w.db, buyer(ana), "purchase_request", [id])).get(id)).toEqual({
      threadId: t.id,
      subject: "Need parts",
    });
    expect(await mailOrigins(w.db, buyer(outsider), "purchase_request", [id])).toEqual(new Map());
  });

  it("keeps subjects and addresses out of the audit trail", async () => {
    const { rows } = await w.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM audit.audit_log
       WHERE entity_type = 'mail_thread'
         AND (coalesce(before::text, '') || coalesce(after::text, '')) ~ '@|Assign|Close me|Make a'`);
    expect(rows[0]!.n).toBe(0);
  });
});
