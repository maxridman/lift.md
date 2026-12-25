import { sql } from "drizzle-orm";
import PostalMime from "postal-mime";

import { beginUpload } from "../../src/modules/documents";
import {
  addInboxMember,
  discardOutgoing,
  failStuckOutgoing,
  getThread,
  listMySignatures,
  listOutgoing,
  listSignatures,
  listThreads,
  MAIL_ATTACHMENTS,
  OUTGOING_REQUESTED,
  requestOutgoing,
  retryOutgoing,
  runFetchAttachments,
  runSend,
  saveSignature,
} from "../../src/modules/mail";
import { removeMessage } from "../../src/modules/mail/db/sync";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { describeWithDb } from "./db";
import { createMailWorld, type MailWorld } from "./mail-world";

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n", "latin1");
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

const incoming = [
  "From: Client <client@firma.md>",
  "To: ana@lift.md, boss@firma.md",
  "Cc: second@firma.md",
  "Subject: Lift oprit",
  "Message-ID: <first@firma.md>",
  "References: <zero@firma.md>",
  "MIME-Version: 1.0",
  "Content-Type: multipart/mixed; boundary=m",
  "",
  "--m",
  "Content-Type: multipart/related; boundary=r",
  "",
  "--r",
  "Content-Type: text/html; charset=utf-8",
  "",
  '<p>Buna <b>ziua</b></p><img src="cid:logo1">',
  "--r",
  "Content-Type: image/png; name=logo.png",
  "Content-ID: <logo1>",
  "Content-Disposition: inline; filename=logo.png",
  "Content-Transfer-Encoding: base64",
  "",
  PNG.toString("base64"),
  "--r--",
  "--m",
  "Content-Type: application/pdf; name=act.pdf",
  "Content-Disposition: attachment; filename=act.pdf",
  "Content-Transfer-Encoding: base64",
  "",
  PDF.toString("base64"),
  "--m--",
  "",
].join("\r\n");

/**
 * M9 phase 6 (ADR-065): replying, forwarding and writing new mail. The
 * address's signature always goes under it; Gmail gets each message once,
 * also when an answer is lost.
 */
describeWithDb("mail: writing", () => {
  let w: MailWorld;
  let ana: UserActor;
  let ion: UserActor;
  let reader: UserActor;
  let admin: UserActor;
  let personal: string;
  let shared: string;
  let threadId: string;
  let sourceId: string;
  let gmailThreadId: string;

  const send = async (outgoingId: string, options?: { lastAttempt?: boolean; at?: Date }) =>
    runSend(
      w.db,
      w.worker,
      {
        box: w.box,
        gateway: w.gmail,
        storage: w.storage,
        now: () => options?.at ?? new Date(),
        wait: () => w.scan(),
      },
      { outgoingId },
      options,
    );
  const later = (minutes: number) => new Date(Date.now() + minutes * 60_000);
  const compose = (
    user: UserActor,
    input: Partial<Parameters<typeof requestOutgoing>[3]> & { mailboxId?: string } = {},
  ) =>
    requestOutgoing(
      w.db,
      user,
      { contacts: w.contacts },
      {
        id: newId(),
        mailboxId: personal,
        kind: "new",
        to: ["client@firma.md"],
        subject: "Oferta",
        body: "Buna ziua",
        ...input,
      },
    );
  const lastSent = async () => PostalMime.parse(w.gmail.sent.at(-1)!.raw);
  const statusOf = async (id: string) =>
    (
      await w.db.execute<{ status: string; error_code: string | null }>(
        sql`SELECT status, error_code FROM mail.outgoing WHERE id = ${id}`,
      )
    ).rows[0]!;

  beforeAll(async () => {
    w = await createMailWorld();
    const office = [
      "identity.self.manage",
      "mail.connect",
      "mail.inbox.read",
      "mail.inbox.work",
    ] as const;
    ana = w.actor(await createUser(w.db, { email: "ana@lift.md" }), office);
    await w.db.execute(sql`
      UPDATE identity."user" SET name = 'Ana Popescu', phone_number = '+37360000001'
       WHERE id = ${ana.userId}`);
    ion = w.actor(await createUser(w.db, { email: "ion@lift.md" }), office);
    reader = w.actor(await createUser(w.db, { email: "eva@lift.md" }), [
      "mail.connect",
      "mail.inbox.read",
    ]);
    admin = w.actor(
      await createUser(w.db, { role: "admin", email: "boss@lift.md" }),
      PERMISSION_CODES,
    );
    personal = await w.connect(ana, { kind: "personal" });
    shared = await w.connect(admin, { kind: "shared", address: "office@lift.md" });
    for (const u of [ion, reader]) {
      await addInboxMember(w.db, admin, {}, { mailboxId: shared, userId: u.userId });
    }
    gmailThreadId = w.gmail.deliver("ana@lift.md", { raw: incoming }).threadId;
    await w.sync(personal);
    await w.sync(shared);
    threadId = (await listThreads(w.db, ana, { mailboxId: personal })).items[0]!.id;
    sourceId = (await getThread(w.db, ana, { threadId })).messages[0]!.id;
  });

  afterAll(() => w?.close());

  it("sends a new message with files and the company signature, and the sync brings it back", async () => {
    await saveSignature(w.db, admin, { address: null, body: "{name}\nTel: {phone}\n{email}" });
    const fileId = await w.upload(ana, "oferta.pdf", PDF);
    const { id } = await compose(ana, {
      to: ["Client@Firma.md"],
      cc: ["client@firma.md", "x@firma.md"],
      bcc: ["hidden@firma.md"],
      body: "Buna <ziua>\nhttps://lift.md",
      fileIds: [fileId],
    });
    expect((await w.events(OUTGOING_REQUESTED)).at(-1)).toEqual({ outgoingId: id });
    expect(await listOutgoing(w.db, ana, { mailboxId: personal })).toMatchObject([
      { id, status: "queued", to: ["client@firma.md"], subject: "Oferta", files: 1 },
    ]);
    expect(await send(id)).toEqual({ outcome: "sent", mailboxId: personal });

    const mail = await lastSent();
    expect(mail.from).toMatchObject({ name: "Ana Popescu", address: "ana@lift.md" });
    expect(mail.to?.map((a) => a.address)).toEqual(["client@firma.md"]);
    expect(mail.cc?.map((a) => a.address)).toEqual(["x@firma.md"]);
    expect(mail.bcc?.map((a) => a.address)).toEqual(["hidden@firma.md"]);
    expect(mail.html).toContain("Buna &lt;ziua&gt;");
    expect(mail.html).toContain("Tel: +37360000001");
    expect(mail.text).toContain("Ana Popescu");
    expect(mail.attachments.map((a) => a.filename)).toEqual(["oferta.pdf"]);
    expect(Buffer.from(mail.attachments[0]!.content as ArrayBuffer).equals(PDF)).toBe(true);

    await w.sync(personal);
    // It is in the synced mail now, so it leaves the list of messages on their way.
    expect(await listOutgoing(w.db, ana, { mailboxId: personal })).toEqual([]);
  });

  it("replies in the same conversation, quoting the message", async () => {
    const { id } = await compose(ana, {
      kind: "reply",
      sourceMessageId: sourceId,
      subject: "Re: Lift oprit",
      body: "Venim azi",
    });
    await send(id);
    expect(w.gmail.sent.at(-1)!.threadId).toBe(gmailThreadId);
    const mail = await lastSent();
    expect(mail.inReplyTo).toBe("<first@firma.md>");
    expect(mail.references).toBe("<zero@firma.md> <first@firma.md>");
    expect(mail.html).toContain("Venim azi");
    expect(mail.html).toContain("<blockquote");
    expect(mail.html).toContain("Buna <b>ziua</b>");
    // The original's inline picture does not travel with a reply.
    expect(mail.html).not.toContain("cid:");
    expect(mail.attachments).toEqual([]);
    await w.sync(personal);
    expect((await getThread(w.db, ana, { threadId })).messages).toHaveLength(2);
  });

  it("forwards with the chosen attachments and the pictures inside the text", async () => {
    const source = (await getThread(w.db, ana, { threadId })).messages.find(
      (m) => m.id === sourceId,
    )!;
    const act = source.attachments.find((a) => a.filename === "act.pdf")!;
    const { id } = await compose(ana, {
      kind: "forward",
      sourceMessageId: sourceId,
      forwardAttachmentIds: [act.id],
      subject: "Fwd: Lift oprit",
      body: "",
    });
    await send(id);
    expect(w.gmail.sent.at(-1)!.threadId).toBeUndefined();
    const mail = await lastSent();
    expect(mail.inReplyTo).toBeUndefined();
    expect(mail.attachments.map((a) => a.filename).sort()).toEqual(["act.pdf", "logo.png"]);
    expect(mail.html).toContain('src="cid:logo1"');
    expect(mail.html).toContain("Forwarded message");
  });

  it("does not forward a program or an infected file, nor a message that is gone", async () => {
    const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200)]);
    const part = (name: string, body: Buffer) => [
      "--m",
      `Content-Type: application/pdf; name=${name}`,
      `Content-Disposition: attachment; filename=${name}`,
      "Content-Transfer-Encoding: base64",
      "",
      body.toString("base64"),
    ];
    const raw = [
      "From: x@evil.md",
      "To: ana@lift.md",
      "Subject: Factura",
      "MIME-Version: 1.0",
      "Content-Type: multipart/mixed; boundary=m",
      "",
      ...part("invoice.pdf", exe),
      ...part("virus.pdf", PDF),
      "--m--",
      "",
    ].join("\r\n");
    const { id: gmailId } = w.gmail.deliver("ana@lift.md", { raw });
    await w.sync(personal);
    const { items } = await listThreads(w.db, ana, { mailboxId: personal });
    const evil = items.find((t) => t.subject === "Factura")!;
    const [source] = (await getThread(w.db, ana, { threadId: evil.id })).messages;
    const file = (name: string) => source!.attachments.find((a) => a.filename === name)!.id;
    const forward = async (name: string) =>
      (
        await compose(ana, {
          kind: "forward",
          sourceMessageId: source!.id,
          forwardAttachmentIds: [file(name)],
        })
      ).id;
    const sent = w.gmail.sent.length;
    expect(await send(await forward("invoice.pdf"))).toEqual({
      outcome: "failed",
      code: "file_unavailable",
    });
    const infected = await forward("virus.pdf");
    const gone = await forward("virus.pdf");
    await runFetchAttachments(
      w.db,
      w.worker,
      { box: w.box, gateway: w.gmail, storage: w.storage },
      { messageId: source!.id, attachmentIds: [file("virus.pdf")] },
    );
    await w.db.execute(sql`
      UPDATE documents.file SET scan_status = 'infected'
       WHERE id = (SELECT file_id FROM mail.attachment WHERE id = ${file("virus.pdf")})`);
    expect(await send(infected)).toEqual({ outcome: "failed", code: "file_unavailable" });

    // Deleted in Gmail: the unsent answers keep their conversation, and are not sent without it.
    await removeMessage(w.db, personal, gmailId);
    expect(await send(gone)).toEqual({ outcome: "failed", code: "source_gone" });
    expect(w.gmail.sent.length).toBe(sent);
    expect((await statusOf(infected)).status).toBe("failed");
  });

  it("stores a form sent twice once, and never answers for someone else's id", async () => {
    const id = newId();
    const before = (await w.events(OUTGOING_REQUESTED)).length;
    await compose(ana, { id });
    await compose(ana, { id });
    expect((await w.events(OUTGOING_REQUESTED)).length).toBe(before + 1);
    await expect(compose(ana, { id, body: "changed" })).rejects.toMatchObject({
      code: "mail_already_queued",
    });
    await expect(compose(ion, { id, mailboxId: shared })).rejects.toMatchObject({
      code: "conflict",
    });
    const sent = w.gmail.sent.length;
    await send(id);
    // The queue delivers at least once.
    expect(await send(id)).toEqual({ outcome: "skipped" });
    expect(w.gmail.sent.length).toBe(sent + 1);
  });

  it.each([{ newMessageId: false }, { newMessageId: true }])(
    "does not send again when Gmail's answer was lost (%o)",
    async (loss) => {
      const { id } = await compose(ana, { subject: "Once" });
      const sent = w.gmail.sent.length;
      w.gmail.loseNextSendAnswer("ana@lift.md", loss);
      await expect(send(id)).rejects.toThrow();
      expect((await statusOf(id)).status).toBe("queued");
      // Too soon: the first attempt may still be running.
      await expect(send(id)).rejects.toThrow("not finished");
      expect(await send(id, { at: later(2) })).toMatchObject({ outcome: "sent" });
      expect(w.gmail.sent.length).toBe(sent + 1);
    },
  );

  it("tells the writer when a message was not sent; they retry or discard it", async () => {
    const { id } = await compose(ana, { subject: "Refused subject" });
    w.gmail.failNext("ana@lift.md", "refused");
    expect(await send(id)).toEqual({ outcome: "failed", code: "refused" });
    const { rows } = await w.db.execute<{ template: string; data: unknown }>(sql`
      SELECT template, data FROM notifications.notification
       WHERE user_id = ${ana.userId} AND template = 'mail.send.failed'
       ORDER BY created_at DESC LIMIT 1`);
    expect(rows).toEqual([{ template: "mail.send.failed", data: { mailboxId: personal } }]);
    const open = await listOutgoing(w.db, ana, { mailboxId: personal });
    expect(open.find((o) => o.id === id)).toMatchObject({ status: "failed", errorCode: "refused" });

    await retryOutgoing(w.db, ana, { outgoingId: id });
    await expect(discardOutgoing(w.db, ana, { outgoingId: id })).rejects.toMatchObject({
      code: "mail_already_handled",
    });
    expect(await send(id, { at: later(2) })).toMatchObject({ outcome: "sent" });
    await expect(retryOutgoing(w.db, ana, { outgoingId: id })).rejects.toMatchObject({
      code: "mail_already_handled",
    });

    const other = await compose(ana);
    w.gmail.failNext("ana@lift.md", "unavailable");
    expect(await send(other.id, { lastAttempt: true })).toEqual({
      outcome: "failed",
      code: "unavailable",
    });
    await discardOutgoing(w.db, ana, { outgoingId: other.id });
    expect((await statusOf(other.id)).status).toBe("discarded");
    expect(await send(other.id, { at: later(5) })).toEqual({ outcome: "skipped" });
  });

  it("marks a message whose job was lost as failed", async () => {
    const { id } = await compose(ana);
    expect(await failStuckOutgoing(w.db, w.worker)).toBe(0);
    expect(await failStuckOutgoing(w.db, w.worker, later(180))).toBe(1);
    expect(await statusOf(id)).toEqual({ status: "failed", error_code: "unavailable" });
    // Sent again by hand: the wait starts anew, however old the message is.
    await w.db.execute(sql`
      UPDATE mail.outgoing SET queued_at = now() - interval '3 hours' WHERE id = ${id}`);
    await retryOutgoing(w.db, ana, { outgoingId: id });
    expect(await failStuckOutgoing(w.db, w.worker)).toBe(0);
  });

  it("lets only the owner write from a personal mailbox, and only working members from a shared one", async () => {
    for (const other of [ion, admin]) {
      await expect(compose(other)).rejects.toMatchObject({ code: "not_found" });
      await expect(listOutgoing(w.db, other, { mailboxId: personal })).rejects.toMatchObject({
        code: "not_found",
      });
    }
    await expect(compose(reader, { mailboxId: shared })).rejects.toMatchObject({
      code: "forbidden",
    });
    const { id } = await compose(ion, { mailboxId: shared });
    expect(await send(id)).toMatchObject({ outcome: "sent" });
    expect((await lastSent()).from?.address).toBe("office@lift.md");
    // A message of another mailbox is never quoted or answered.
    await expect(
      compose(ion, { mailboxId: shared, kind: "reply", sourceMessageId: sourceId }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("refuses files that are not the writer's, too many recipients and broken addresses", async () => {
    const foreign = await w.upload(ion, "secret.pdf", PDF);
    await expect(compose(ana, { fileIds: [foreign] })).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(compose(ana, { to: [] })).rejects.toThrow();
    await expect(compose(ana, { to: ["a@b.md\r\nBcc: x@y.md"] })).rejects.toThrow();
    const many = Array.from({ length: 51 }, (_, i) => `p${i}@firma.md`);
    await expect(compose(ana, { to: many })).rejects.toThrow();
    const big = await w.upload(ana, "big.pdf", Buffer.alloc(19 * 1024 * 1024));
    await expect(compose(ana, { fileIds: [big] })).rejects.toMatchObject({
      code: "mail_too_large",
    });
  });

  it("uses an address's own signature over the company one; only its managers change them", async () => {
    await expect(
      saveSignature(w.db, ana, { address: "ana@lift.md", body: "x" }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await saveSignature(w.db, admin, {
      address: "Office@lift.md",
      body: '<b>Lift Office</b><script>x</script><img src="https://lift.md/logo.png">',
    });
    const book = await listSignatures(w.db, admin, { contacts: w.contacts });
    const office = book.addresses.find((a) => a.address === "office@lift.md")!;
    expect(office.kind).toBe("shared");
    expect(office.html).toContain("<b>Lift Office</b>");
    expect(office.html).not.toContain("script");
    expect(book.addresses.find((a) => a.address === "ana@lift.md")).toMatchObject({
      own: null,
      name: "Ana Popescu",
    });
    expect(await listMySignatures(w.db, ion, { contacts: w.contacts })).toEqual([
      { mailboxId: shared, html: office.html },
    ]);

    const { id } = await compose(ion, { mailboxId: shared });
    // Changed after the message was written: what the writer saw is what goes.
    await saveSignature(w.db, admin, { address: "office@lift.md", body: "" });
    await send(id);
    expect((await lastSent()).html).toContain("<b>Lift Office</b>");
    const after = await listSignatures(w.db, admin, { contacts: w.contacts });
    expect(after.addresses.find((a) => a.address === "office@lift.md")!.own).toBeNull();
  });

  it("keeps addresses, subjects, text and file names out of the audit and the bell", async () => {
    const { fileId } = await beginUpload(
      w.db,
      ana,
      w.storage,
      { originalName: "Avertisment Popescu.pdf", sizeBytes: 10, sha256: "0".repeat(64) },
      MAIL_ATTACHMENTS,
    );
    const { rows: uploads } = await w.db.execute<{ after: object }>(
      sql`SELECT after FROM audit.audit_log WHERE entity_id = ${fileId}`,
    );
    expect(uploads).toHaveLength(1);
    expect(JSON.stringify(uploads)).not.toContain("Popescu");
    const { rows } = await w.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM audit.audit_log
       WHERE entity_type IN ('mail_outgoing', 'mail_signature')
         AND (coalesce(after::text, '') || coalesce(before::text, '')) ~ '@|Oferta|Refused|Buna'`);
    expect(rows[0]!.n).toBe(0);
  });
});
