import { sql } from "drizzle-orm";
import PostalMime from "postal-mime";

import { clientAddressBook, staffDirectory } from "../../src/composition";
import { createFakeZoho, type FakeZoho } from "../../src/integrations/zoho/fake";
import {
  addInboxMember,
  changeThread,
  connectZoho,
  disconnectMailbox,
  failStuckOutgoing,
  type FolderStates,
  getThread,
  type ImapGateway,
  listMyMailboxes,
  listOutgoing,
  listSharedInboxes,
  listThreads,
  MAILBOX_AUTHORIZED,
  requestAttachments,
  requestOutgoing,
  retryOutgoing,
  runConnect,
  runFetchAttachments,
  runModify,
  runRevoke,
  runSend,
  runSync,
  startConnect,
  THREAD_MODIFIED,
} from "../../src/modules/mail";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { describeWithDb } from "./db";
import { createMailWorld, type MailWorld } from "./mail-world";

const DAY = 86_400_000;
const MINUTE = 60_000;
const PASSWORD = "app-pass-1234";

interface Mail {
  id?: string;
  subject?: string;
  from?: string;
  refs?: string;
  replyTo?: string;
}
const mail = ({ id = newId(), subject = "Lift", from = "client@firma.md", ...m }: Mail = {}) =>
  [
    `Message-ID: <${id}@firma.md>`,
    `From: Client <${from}>`,
    "To: service@lift.md",
    `Subject: ${subject}`,
    "Date: Mon, 28 Dec 2026 10:00:00 +0200",
    ...(m.refs ? [`References: ${m.refs}`] : []),
    ...(m.replyTo ? [`In-Reply-To: ${m.replyTo}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: multipart/mixed; boundary=m",
    "",
    "--m",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Buna ziua",
    "--m",
    "Content-Type: application/pdf; name=act.pdf",
    "Content-Disposition: attachment; filename=act.pdf",
    "",
    "%PDF-1.4 %%EOF",
    "--m--",
    "",
  ].join("\r\n");

/**
 * Zoho mailboxes (ADR-112) on an in-memory IMAP server: connecting with an
 * app password, following folders without a change log, and sending where the
 * server can't be asked "did you get it?".
 */
describeWithDb("mail: Zoho", () => {
  let w: MailWorld;
  let zoho: FakeZoho;
  let ana: UserActor;
  let admin: UserActor;
  let n = 0;

  const deps = () => ({ box: w.box, gateway: null, imap: zoho });
  const connectDeps = () => ({ box: w.box, zoho: true, staff: staffDirectory });
  const codeOf = async (mailboxId: string) =>
    (
      await w.db.execute<{ code_id: string }>(sql`
        SELECT payload->>'codeId' AS code_id FROM platform.outbox
         WHERE event_type = ${MAILBOX_AUTHORIZED} AND aggregate_id = ${mailboxId}
         ORDER BY occurred_at DESC, event_id DESC LIMIT 1`)
    ).rows[0]!.code_id;
  const stateOf = async (id: string) =>
    (
      await w.db.execute<{ status: string; error_code: string | null; history_id: string | null }>(
        sql`SELECT status, error_code, history_id FROM mail.mailbox WHERE id = ${id}`,
      )
    ).rows[0]!;

  /** A fresh shared inbox, so every test starts from an empty mailbox. */
  async function inbox(): Promise<{ id: string; address: string }> {
    const address = `box${++n}@lift.md`;
    const { mailboxId } = await connectZoho(w.db, admin, connectDeps(), {
      kind: "shared",
      address,
      password: PASSWORD,
    });
    expect(await runConnect(w.db, w.worker, deps(), { codeId: await codeOf(mailboxId) })).toBe(
      "connected",
    );
    await addInboxMember(w.db, admin, {}, { mailboxId, userId: ana.userId });
    return { id: mailboxId, address };
  }
  const sync = (
    mailboxId: string,
    options: { batch?: number; now?: () => Date; folderStates?: FolderStates } = {},
  ) =>
    runSync(
      w.db,
      w.worker,
      { ...deps(), addressBook: clientAddressBook, ...options },
      { mailboxId },
    );
  const messages = async (mailboxId: string) =>
    (
      await w.db.execute<{
        subject: string;
        label_ids: string[];
        unread: boolean;
        trashed: boolean;
        thread_id: string;
        direction: string;
      }>(sql`SELECT subject, label_ids, unread, trashed, thread_id, direction FROM mail.message
              WHERE mailbox_id = ${mailboxId} ORDER BY subject`)
    ).rows;
  const bells = async () =>
    Number(
      (
        await w.db.execute<{ n: string }>(
          sql`SELECT count(*) AS n FROM notifications.notification WHERE template = 'mail.inbox.received'`,
        )
      ).rows[0]!.n,
    );

  beforeAll(async () => {
    w = await createMailWorld();
    zoho = createFakeZoho();
    ana = w.actor(await createUser(w.db, { email: "ana@lift.md" }), [
      "identity.self.manage",
      "mail.connect",
      "mail.inbox.read",
      "mail.inbox.work",
    ]);
    admin = w.actor(
      await createUser(w.db, { role: "admin", email: "boss@lift.md" }),
      PERMISSION_CODES,
    );
  });
  afterEach(() => expect(zoho.openSessions).toBe(0));
  afterAll(() => w?.close());

  describe("connecting", () => {
    it("keeps the password only sealed, once Zoho accepted it", async () => {
      const { mailboxId } = await connectZoho(w.db, ana, connectDeps(), {
        kind: "personal",
        password: ` ${PASSWORD} `,
      });
      expect(await stateOf(mailboxId)).toMatchObject({ status: "connecting" });
      const [event] = (await w.events(MAILBOX_AUTHORIZED)).slice(-1);
      expect(JSON.stringify(event)).not.toContain(PASSWORD);
      const codeId = await codeOf(mailboxId);
      expect(await runConnect(w.db, w.worker, deps(), { codeId })).toBe("connected");
      expect(await runConnect(w.db, w.worker, deps(), { codeId })).toBe("gone");
      expect(await listMyMailboxes(w.db, ana)).toMatchObject([
        { address: "ana@lift.md", provider: "zoho", status: "active" },
      ]);
      const { rows } = await w.db.execute(sql`
        SELECT 1 FROM mail.oauth_code
        UNION ALL SELECT 1 FROM audit.audit_log WHERE before::text || after::text LIKE ${`%${PASSWORD}%`}`);
      expect(rows).toEqual([]);

      await disconnectMailbox(w.db, ana, {}, { mailboxId });
      // At once, not when the worker gets to it: only its owner can end it at Zoho.
      const left = await w.db.execute(
        sql`SELECT 1 FROM mail.mailbox_secret WHERE mailbox_id = ${mailboxId}`,
      );
      expect(left.rows).toEqual([]);
      expect(await runRevoke(w.db, w.worker, deps(), { mailboxId })).toBe("none");
    });

    it("says what was wrong, and takes another password after that", async () => {
      const input = { kind: "shared" as const, address: "retry@lift.md" };
      const { mailboxId } = await connectZoho(w.db, admin, connectDeps(), {
        ...input,
        password: "wrong",
      });
      await runConnect(w.db, w.worker, deps(), { codeId: await codeOf(mailboxId) });
      expect(await stateOf(mailboxId)).toMatchObject({
        status: "error",
        error_code: "invalid_grant",
      });
      zoho.failNext("retry@lift.md", "imap_off");
      const again = await connectZoho(w.db, admin, connectDeps(), { ...input, password: PASSWORD });
      expect(again.mailboxId).toBe(mailboxId);
      await runConnect(w.db, w.worker, deps(), { codeId: await codeOf(mailboxId) });
      expect(await stateOf(mailboxId)).toMatchObject({ status: "error", error_code: "imap_off" });
    });

    it("doesn't turn a Gmail mailbox into a Zoho one", async () => {
      const gmailDeps = {
        box: w.box,
        gateway: w.gmail,
        appUrl: "https://crm.lift.md",
        staff: staffDirectory,
      };
      const input = { kind: "shared" as const, address: "google@lift.md" };
      await startConnect(w.db, admin, gmailDeps, input);
      await expect(
        connectZoho(w.db, admin, connectDeps(), { ...input, password: PASSWORD }),
      ).rejects.toMatchObject({ code: "mailbox_other_provider" });
      const shared = await listSharedInboxes(w.db, admin);
      expect(shared.find((s) => s.address === "google@lift.md")?.provider).toBe("gmail");
    });

    it("needs the right to connect that kind, and Zoho switched on", async () => {
      const shared = { kind: "shared" as const, address: "new@lift.md", password: PASSWORD };
      await expect(connectZoho(w.db, ana, connectDeps(), shared)).rejects.toMatchObject({
        status: 403,
      });
      await expect(
        connectZoho(w.db, admin, { ...connectDeps(), zoho: false }, shared),
      ).rejects.toMatchObject({ code: "mail_off" });
    });
  });

  describe("syncing", () => {
    it("copies 90 days, oldest first and in batches, then follows without copying twice", async () => {
      const { id, address } = await inbox();
      const before = await bells();
      for (const [i, age] of [80, 40, 5, 100].entries()) {
        zoho.deliver(address, i === 1 ? "Projects/Alba" : "INBOX", mail({ subject: `m${age}` }), {
          internalDate: Date.now() - age * DAY,
          seen: i === 1,
        });
      }
      expect(await sync(id, { batch: 2 })).toMatchObject({ outcome: "backfilling", imported: 2 });
      expect((await messages(id)).map((m) => m.subject)).toEqual(["m40", "m80"]);
      expect(await stateOf(id)).toMatchObject({ history_id: null });
      expect(await sync(id, { batch: 2 })).toMatchObject({ outcome: "synced", imported: 1 });
      expect(await stateOf(id)).toMatchObject({ history_id: "imap" });
      expect(await sync(id)).toEqual({
        outcome: "synced",
        imported: 0,
        updated: 0,
        removed: 0,
        skipped: 0,
      });
      expect((await messages(id)).map((m) => [m.subject, m.label_ids])).toEqual([
        ["m40", []],
        ["m5", ["INBOX", "UNREAD"]],
        ["m80", ["INBOX", "UNREAD"]],
      ]);
      // Old mail being copied is not news.
      expect(await bells()).toBe(before);
    });

    it("rings for new mail in the inbox, but not for old mail moved there", async () => {
      const { id, address } = await inbox();
      await sync(id);
      const before = await bells();
      zoho.deliver(address, "INBOX", mail(), { internalDate: Date.now() - 20 * DAY });
      await sync(id);
      expect(await bells()).toBe(before);
      zoho.deliver(address, "INBOX", mail());
      await sync(id);
      expect(await bells()).toBe(before + 1);
    });

    it("follows read marks and moves made in Zoho, keeping the message", async () => {
      const { id, address } = await inbox();
      const uid = zoho.deliver(address, "INBOX", mail());
      await sync(id);
      const [first] = await messages(id);
      zoho.mark(address, "INBOX", uid, true);
      expect(await sync(id)).toMatchObject({ updated: 1 });
      expect(await messages(id)).toMatchObject([{ unread: false, label_ids: ["INBOX"] }]);

      const inTrash = zoho.moveThere(address, "INBOX", uid, "Trash");
      expect(await sync(id)).toMatchObject({ imported: 0, removed: 0 });
      expect(await messages(id)).toMatchObject([{ trashed: true, thread_id: first!.thread_id }]);
      zoho.moveThere(address, "Trash", inTrash, "Projects/Alba");
      await sync(id);
      await sync(id);
      expect(await messages(id)).toMatchObject([
        { trashed: false, label_ids: [], thread_id: first!.thread_id },
      ]);
    });

    it("removes a deleted message only when two runs in a row miss it", async () => {
      const { id, address } = await inbox();
      zoho.deliver(address, "INBOX", mail({ subject: "keep" }));
      const uid = zoho.deliver(address, "INBOX", mail({ subject: "gone" }));
      await sync(id);
      // The server answers one listing with nothing: nothing is lost.
      zoho.blankNextListing(address, "INBOX");
      expect(await sync(id)).toMatchObject({ removed: 0 });
      expect(await sync(id)).toMatchObject({ removed: 0 });
      expect(await messages(id)).toHaveLength(2);

      zoho.remove(address, "INBOX", uid);
      expect(await sync(id)).toMatchObject({ removed: 0 });
      expect(await sync(id)).toMatchObject({ removed: 1 });
      expect((await messages(id)).map((m) => m.subject)).toEqual(["keep"]);
    });

    it("keeps mail that only grew older than the 90 days", async () => {
      const { id, address } = await inbox();
      zoho.deliver(address, "INBOX", mail(), { internalDate: Date.now() - 89 * DAY });
      await sync(id);
      for (const days of [1, 2, 30]) {
        await sync(id, { now: () => new Date(Date.now() + days * DAY) });
      }
      expect(await messages(id)).toHaveLength(1);
    });

    it("changes nothing when a folder can't be listed", async () => {
      const { id, address } = await inbox();
      const uid = zoho.deliver(address, "INBOX", mail());
      await sync(id);
      zoho.remove(address, "INBOX", uid);
      for (let i = 0; i < 3; i++) {
        zoho.failNext(address, "unavailable");
        expect(await sync(id)).toEqual({ outcome: "failed", code: "unavailable" });
      }
      expect(await messages(id)).toHaveLength(1);
      expect(await stateOf(id)).toMatchObject({ status: "active" });
      zoho.failNext(address, "invalid_grant");
      await sync(id);
      expect(await stateOf(id)).toMatchObject({ status: "error", error_code: "invalid_grant" });
    });

    it("recognises its messages when the server numbers a folder anew", async () => {
      const { id, address } = await inbox();
      zoho.deliver(address, "INBOX", mail({ subject: "a" }));
      zoho.deliver(address, "INBOX", mail({ subject: "b" }));
      await sync(id);
      const before = await messages(id);
      zoho.renumber(address, "INBOX");
      await sync(id);
      await sync(id);
      expect(await sync(id)).toMatchObject({ imported: 0, removed: 0, updated: 0 });
      expect(await messages(id)).toEqual(before);
    });

    it("keeps more moved or renumbered messages than one run copies", async () => {
      const { id, address } = await inbox();
      const uids = ["a", "b", "c", "d", "e"].map((subject) =>
        zoho.deliver(address, "INBOX", mail({ subject })),
      );
      await sync(id);
      const before = await messages(id);
      for (const uid of uids) zoho.moveThere(address, "INBOX", uid, "Projects/Alba");
      for (let i = 0; i < 4; i++) {
        expect(await sync(id, { batch: 2 })).toMatchObject({ imported: 0, removed: 0 });
      }
      zoho.renumber(address, "Projects/Alba");
      for (let i = 0; i < 4; i++) {
        expect(await sync(id, { batch: 2 })).toMatchObject({ imported: 0, removed: 0 });
      }
      const threads = (rows: Awaited<ReturnType<typeof messages>>) => rows.map((m) => m.thread_id);
      expect(threads(await messages(id))).toEqual(threads(before));
    });

    it("tries a message again after a failure that was not the message's", async () => {
      const { id, address } = await inbox();
      zoho.deliver(address, "INBOX", mail());
      const addressBook = {
        ...clientAddressBook,
        match: () => Promise.reject(new Error("the database went away")),
      };
      await expect(
        runSync(w.db, w.worker, { ...deps(), addressBook }, { mailboxId: id }),
      ).rejects.toThrow("went away");
      expect(await messages(id)).toHaveLength(0);
      expect(await sync(id)).toMatchObject({ imported: 1, skipped: 0 });
    });

    it("puts new mail in the queue when a copy in another folder is older", async () => {
      const { id, address } = await inbox();
      const raw = mail({ subject: "two places" });
      const internalDate = Date.now() - MINUTE;
      zoho.deliver(address, "Projects/Alba", raw, { internalDate: internalDate - MINUTE });
      zoho.deliver(address, "INBOX", raw, { internalDate });
      await sync(id);
      const { items } = await listThreads(w.db, ana, { mailboxId: id });
      expect(items).toMatchObject([{ status: "open" }]);
    });

    it("forgets an old place at the edge of the 90 days once the message lies elsewhere", async () => {
      const { id, address } = await inbox();
      const uid = zoho.deliver(address, "INBOX", mail(), {
        internalDate: Date.now() - 89 * DAY,
      });
      await sync(id);
      zoho.moveThere(address, "INBOX", uid, "Projects/Alba");
      await sync(id);
      expect(await messages(id)).toMatchObject([{ label_ids: ["UNREAD"] }]);
    });

    it("keeps a moved message whose new place could not be read once", async () => {
      const { id, address } = await inbox();
      const folderStates: FolderStates = new Map();
      const uid = zoho.deliver(address, "INBOX", mail());
      await sync(id, { folderStates });
      zoho.moveThere(address, "INBOX", uid, "Projects/Alba");
      // The server lists the message there but leaves it out when asked for its headers.
      const partial: ImapGateway = {
        open: (account) => ({
          ...zoho.open(account),
          headers: () => Promise.resolve(new Map<number, Buffer>()),
        }),
      };
      const books = { addressBook: clientAddressBook, folderStates };
      await runSync(w.db, w.worker, { ...deps(), ...books, imap: partial }, { mailboxId: id });
      await sync(id, { folderStates });
      await sync(id, { folderStates });
      expect(await messages(id)).toMatchObject([{ label_ids: ["UNREAD"] }]);
    });

    it("joins answers to their conversation, also when they come first", async () => {
      const { id, address } = await inbox();
      zoho.deliver(address, "INBOX", mail({ id: "r2", subject: "2", refs: "<r1@firma.md>" }));
      await sync(id);
      zoho.deliver(address, "INBOX", mail({ id: "r1", subject: "1" }));
      await sync(id);
      zoho.deliver(address, "INBOX", mail({ id: "r3", subject: "3", replyTo: "<r2@firma.md>" }));
      zoho.deliver(address, "INBOX", mail({ id: "other", subject: "4" }));
      await sync(id);
      const threads = (await messages(id)).map((m) => m.thread_id);
      expect(new Set(threads.slice(0, 3)).size).toBe(1);
      expect(threads[3]).not.toBe(threads[0]);
    });

    it("shows one message for copies in several folders", async () => {
      const { id, address } = await inbox();
      const raw = mail({ from: address });
      zoho.deliver(address, "Sent", raw, { seen: true });
      zoho.deliver(address, "INBOX", raw);
      await sync(id);
      const [only, ...more] = await messages(id);
      expect(more).toEqual([]);
      expect(only).toMatchObject({ direction: "out", unread: false });
      expect([...only!.label_ids].sort()).toEqual(["INBOX", "SENT"]);
    });

    it("lists only the folders that changed, and all of them now and then", async () => {
      const { id, address } = await inbox();
      const folderStates: FolderStates = new Map();
      zoho.deliver(address, "INBOX", mail());
      await sync(id, { folderStates });
      const count = async (minutes: number) => {
        const before = zoho.listings;
        const now = () => new Date(Date.now() + minutes * MINUTE);
        await sync(id, { folderStates, now });
        return zoho.listings - before;
      };
      await count(0);
      expect(await count(1)).toBe(0);
      const uid = zoho.deliver(address, "INBOX", mail());
      expect(await count(2)).toBe(1);
      expect(await messages(id)).toHaveLength(2);
      zoho.remove(address, "INBOX", uid);
      // Once missed, the folder is looked at again although it looks the same.
      expect(await count(3)).toBe(1);
      expect(await count(4)).toBe(1);
      expect(await messages(id)).toHaveLength(1);
      expect(await count(5)).toBe(0);
      expect(await count(16)).toBe(3);
    });
  });

  describe("changing", () => {
    async function apply(threadId: string, action: Parameters<typeof changeThread>[2]["action"]) {
      await changeThread(w.db, ana, { threadId, action });
      return runModify(w.db, w.worker, deps(), (await w.events(THREAD_MODIFIED)).at(-1));
    }

    it("marks, trashes and restores in Zoho, and the next runs agree", async () => {
      const { id, address } = await inbox();
      zoho.deliver(address, "INBOX", mail({ id: `${address}-a`, subject: "a" }));
      zoho.deliver(
        address,
        "Sent",
        mail({ subject: "b", from: address, refs: `<${address}-a@firma.md>` }),
        { seen: true },
      );
      await sync(id);
      const { items } = await listThreads(w.db, ana, { mailboxId: id });
      const threadId = items[0]!.id;

      expect(await apply(threadId, "read")).toBe("applied");
      expect(zoho.folder(address, "INBOX")).toMatchObject([{ seen: true }]);
      expect(await apply(threadId, "trash")).toBe("applied");
      expect(zoho.folder(address, "Trash")).toHaveLength(2);
      expect(await sync(id)).toMatchObject({ updated: 0, imported: 0, removed: 0 });
      expect(await sync(id)).toMatchObject({ removed: 0 });

      expect(await apply(threadId, "untrash")).toBe("applied");
      expect(zoho.folder(address, "INBOX")).toHaveLength(1);
      // What the mailbox sent goes back to its sent mail, not to the inbox.
      expect(zoho.folder(address, "Sent")).toHaveLength(1);
      await sync(id);
      await sync(id);
      expect(await messages(id)).toMatchObject([
        { subject: "a", trashed: false },
        { subject: "b", trashed: false },
      ]);
    });

    it("changes a message that was moved in Zoho since the last run", async () => {
      const { id, address } = await inbox();
      const uid = zoho.deliver(address, "INBOX", mail());
      await sync(id);
      zoho.moveThere(address, "INBOX", uid, "Projects/Alba");
      const { items } = await listThreads(w.db, ana, { mailboxId: id });
      expect(await apply(items[0]!.id, "trash")).toBe("applied");
      expect(zoho.folder(address, "Projects/Alba")).toHaveLength(0);
      expect(zoho.folder(address, "Trash")).toHaveLength(1);
    });

    it("fetches an attachment, also after the message was moved", async () => {
      const { id, address } = await inbox();
      const uid = zoho.deliver(address, "INBOX", mail());
      await sync(id);
      zoho.moveThere(address, "INBOX", uid, "Projects/Alba");
      const { items } = await listThreads(w.db, ana, { mailboxId: id });
      const [message] = (await getThread(w.db, ana, { threadId: items[0]!.id })).messages;
      const attachmentIds = message!.attachments.map((a) => a.id);
      await requestAttachments(w.db, ana, { attachmentIds });
      expect(
        await runFetchAttachments(
          w.db,
          w.worker,
          { ...deps(), storage: w.storage },
          { messageId: message!.id, attachmentIds },
        ),
      ).toEqual({ outcome: "fetched", stored: 1 });
    });
  });

  describe("sending", () => {
    const at = (minutes: number) => new Date(Date.now() + minutes * MINUTE);
    const send = (outgoingId: string, now = new Date(), lastAttempt = false) =>
      runSend(
        w.db,
        w.worker,
        { ...deps(), storage: w.storage, now: () => now },
        { outgoingId },
        { lastAttempt },
      );
    const write = async (
      mailboxId: string,
      input: Partial<Parameters<typeof requestOutgoing>[3]> = {},
    ) =>
      (
        await requestOutgoing(
          w.db,
          ana,
          { contacts: w.contacts },
          {
            id: newId(),
            mailboxId,
            kind: "new",
            to: ["client@firma.md"],
            subject: "Oferta",
            body: "Buna ziua",
            ...input,
          },
        )
      ).id;
    const sentBy = (address: string) => zoho.sent.filter((s) => s.address === address);
    const outgoing = (mailboxId: string) => listOutgoing(w.db, ana, { mailboxId });

    it("names Bcc only on the envelope, and the sync brings the message back", async () => {
      const { id, address } = await inbox();
      await sync(id);
      const outgoingId = await write(id, { cc: ["x@firma.md"], bcc: ["hidden@firma.md"] });
      expect(await send(outgoingId)).toEqual({ outcome: "sent", mailboxId: id });
      const [one] = sentBy(address);
      expect(one!.to).toEqual(["client@firma.md", "x@firma.md", "hidden@firma.md"]);
      expect(one!.raw.toString()).not.toContain("hidden@firma.md");
      expect(await outgoing(id)).toMatchObject([{ status: "sent", refused: [] }]);
      await sync(id);
      expect(await messages(id)).toMatchObject([{ direction: "out", subject: "Oferta" }]);
      expect(await outgoing(id)).toEqual([]);
    });

    it("answers in the conversation", async () => {
      const { id, address } = await inbox();
      zoho.deliver(address, "INBOX", mail({ id: `${address}-q`, refs: "<start@firma.md>" }));
      await sync(id);
      const { items } = await listThreads(w.db, ana, { mailboxId: id });
      const thread = await getThread(w.db, ana, { threadId: items[0]!.id });
      await send(await write(id, { kind: "reply", sourceMessageId: thread.messages[0]!.id }));
      const parsed = await PostalMime.parse(sentBy(address)[0]!.raw);
      expect(parsed.inReplyTo).toBe(`<${address}-q@firma.md>`);
      expect(parsed.references).toContain("<start@firma.md>");
      await sync(id);
      expect((await getThread(w.db, ana, { threadId: thread.id })).messages).toHaveLength(2);
    });

    it("tries again by itself after a failure that sent nothing", async () => {
      const { id, address } = await inbox();
      const outgoingId = await write(id);
      zoho.failNext(address, "unavailable");
      await expect(send(outgoingId)).rejects.toMatchObject({ code: "unavailable" });
      // No waiting and no doubt: nothing had been handed over.
      expect(await send(outgoingId)).toMatchObject({ outcome: "sent" });
      expect(sentBy(address)).toHaveLength(1);
    });

    it("finds a message whose answer was lost instead of sending it twice", async () => {
      const { id, address } = await inbox();
      const outgoingId = await write(id);
      zoho.nextSend(address, { lost: "delivered" });
      await expect(send(outgoingId)).rejects.toMatchObject({ code: "unconfirmed" });
      expect(await send(outgoingId, at(2))).toMatchObject({ outcome: "sent" });
      expect(sentBy(address)).toHaveLength(1);
    });

    it("leaves a doubtful message to its writer, who may send it again", async () => {
      const { id, address } = await inbox();
      const outgoingId = await write(id);
      zoho.nextSend(address, { lost: "undelivered" });
      await expect(send(outgoingId)).rejects.toMatchObject({ code: "unconfirmed" });
      expect(await send(outgoingId, at(2))).toEqual({ outcome: "failed", code: "unconfirmed" });
      expect(sentBy(address)).toHaveLength(0);
      expect(await outgoing(id)).toMatchObject([{ status: "failed", errorCode: "unconfirmed" }]);

      await w.db.execute(sql`
        UPDATE mail.outgoing SET attempted_at = now() - interval '5 minutes' WHERE id = ${outgoingId}`);
      await retryOutgoing(w.db, ana, { outgoingId });
      expect(await send(outgoingId, at(4))).toMatchObject({ outcome: "sent" });
      expect(sentBy(address)).toHaveLength(1);
    });

    it("never calls a doubtful message unsent when the mailbox can't be asked", async () => {
      const { id, address } = await inbox();
      const outgoingId = await write(id);
      zoho.nextSend(address, { lost: "delivered" });
      await expect(send(outgoingId)).rejects.toMatchObject({ code: "unconfirmed" });
      zoho.failNext(address, "unavailable");
      expect(await send(outgoingId, at(2), true)).toEqual({
        outcome: "failed",
        code: "unconfirmed",
      });
    });

    it("never calls a doubtful message unsent when the mailbox went meanwhile", async () => {
      const { id, address } = await inbox();
      const outgoingId = await write(id);
      zoho.nextSend(address, { lost: "delivered" });
      await expect(send(outgoingId)).rejects.toMatchObject({ code: "unconfirmed" });
      await w.db.execute(sql`UPDATE mail.mailbox SET status = 'error' WHERE id = ${id}`);
      expect(await send(outgoingId, at(2))).toEqual({ outcome: "failed", code: "unconfirmed" });
    });

    it("asks the writer about a doubtful message whose job was lost", async () => {
      const { id, address } = await inbox();
      const outgoingId = await write(id);
      zoho.nextSend(address, { lost: "delivered" });
      await expect(send(outgoingId)).rejects.toMatchObject({ code: "unconfirmed" });
      await failStuckOutgoing(w.db, w.worker, at(3 * 60));
      expect(await outgoing(id)).toMatchObject([{ status: "failed", errorCode: "unconfirmed" }]);
    });

    it("does not send again by itself when the writer's own retry is in doubt too", async () => {
      const { id, address } = await inbox();
      const outgoingId = await write(id);
      zoho.nextSend(address, { lost: "undelivered" });
      await expect(send(outgoingId)).rejects.toMatchObject({ code: "unconfirmed" });
      await send(outgoingId, at(2));
      await w.db.execute(sql`
        UPDATE mail.outgoing SET attempted_at = now() - interval '5 minutes' WHERE id = ${outgoingId}`);
      await retryOutgoing(w.db, ana, { outgoingId });
      zoho.nextSend(address, { lost: "undelivered" });
      // The worker's clock may run behind: the retry's time must not matter.
      await expect(send(outgoingId, at(-3))).rejects.toMatchObject({ code: "unconfirmed" });
      expect(await send(outgoingId, at(6))).toEqual({ outcome: "failed", code: "unconfirmed" });
      expect(sentBy(address)).toHaveLength(0);
    });

    it("tells who did not get a message the others got", async () => {
      const { id, address } = await inbox();
      const outgoingId = await write(id, { cc: ["gone@firma.md"] });
      zoho.nextSend(address, { refuse: ["gone@firma.md"] });
      expect(await send(outgoingId)).toMatchObject({ outcome: "sent" });
      await sync(id);
      expect(await outgoing(id)).toMatchObject([{ status: "sent", refused: ["gone@firma.md"] }]);
    });
  });
});
