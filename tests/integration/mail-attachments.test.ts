import { sql } from "drizzle-orm";

import {
  attachmentDownload,
  attachmentStatuses,
  ATTACHMENTS_REQUESTED,
  addInboxMember,
  copyAttachment,
  getThread,
  listThreads,
  requestAttachments,
  runFetchAttachments,
} from "../../src/modules/mail";
import { PERMISSION_CODES, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { describeWithDb } from "./db";
import { createMailWorld, type MailWorld } from "./mail-world";

const PDF = Buffer.from("%PDF-1.4\n%âãÏÓ\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "latin1");
// A Windows program: the "MZ" header.
const EXE = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200, 1)]);

function withFiles(subject: string, files: { name: string; type: string; bytes: Buffer }[]) {
  const parts = files.map(
    (f) =>
      `--b\r\nContent-Type: ${f.type}; name="${f.name}"\r\n` +
      `Content-Disposition: attachment; filename="${f.name}"\r\n` +
      `Content-Transfer-Encoding: base64\r\n\r\n${f.bytes.toString("base64")}\r\n`,
  );
  return (
    `From: client@firma.md\r\nTo: ana@lift.md\r\nSubject: ${subject}\r\nMessage-ID: <${newId()}@t>\r\n` +
    `MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=b\r\n\r\n` +
    `--b\r\nContent-Type: text/plain\r\n\r\nSee attached\r\n${parts.join("")}--b--\r\n`
  );
}

/**
 * M9 (ADR-065): opening attachments. The worker copies them from Gmail once;
 * they are served only when scanned, only to those who read the mailbox.
 */
describeWithDb("mail: attachments", () => {
  let w: MailWorld;
  let ana: UserActor;
  let ion: UserActor;
  let admin: UserActor;
  let personal: string;
  let shared: string;

  const deps = () => ({ box: w.box, gateway: w.gmail, storage: w.storage });
  const attachmentsOf = async (user: UserActor, mailboxId: string, q: string) => {
    const [t] = (await listThreads(w.db, user, { mailboxId, q })).items;
    return (await getThread(w.db, user, { threadId: t!.id })).messages[0]!.attachments;
  };
  const lastRequest = async () => (await w.events(ATTACHMENTS_REQUESTED)).at(-1);

  beforeAll(async () => {
    w = await createMailWorld();
    const office = [
      "identity.self.manage",
      "mail.connect",
      "mail.inbox.read",
      "files.private",
    ] as const;
    ana = w.actor(await createUser(w.db, { email: "ana@lift.md" }), office);
    ion = w.actor(await createUser(w.db, { email: "ion@lift.md" }), office);
    admin = w.actor(
      await createUser(w.db, { role: "admin", email: "boss@lift.md" }),
      PERMISSION_CODES,
    );
    personal = await w.connect(ana, { kind: "personal" });
    shared = await w.connect(admin, { kind: "shared", address: "office@lift.md" });
    await addInboxMember(w.db, admin, {}, { mailboxId: shared, userId: ion.userId });
    w.gmail.deliver("ana@lift.md", {
      raw: withFiles("Contract", [
        { name: "contract.pdf", type: "application/pdf", bytes: PDF },
        { name: "photo.pdf", type: "application/pdf", bytes: EXE },
      ]),
    });
    w.gmail.deliver("ana@lift.md", {
      raw: withFiles("Slow", [{ name: "a.pdf", type: "application/pdf", bytes: PDF }]),
    });
    w.gmail.deliver("office@lift.md", {
      raw: withFiles("Shared", [{ name: "b.pdf", type: "application/pdf", bytes: PDF }]),
    });
    await w.sync(personal);
    await w.sync(shared);
  });

  afterAll(() => w?.close());

  it("copies an attachment from Gmail when it is first opened, and serves it once scanned", async () => {
    const [pdf] = await attachmentsOf(ana, personal, "Contract");
    const ids = { attachmentIds: [pdf!.id] };
    expect(await attachmentStatuses(w.db, ana, ids)).toEqual({ [pdf!.id]: "remote" });
    await expect(
      attachmentDownload(w.db, ana, w.storage, { attachmentId: pdf!.id }),
    ).rejects.toMatchObject({ code: "not_found" });

    expect(await requestAttachments(w.db, ana, ids)).toEqual({ [pdf!.id]: "pending" });
    const payload = await lastRequest();
    expect(await runFetchAttachments(w.db, w.worker, deps(), payload)).toEqual({
      outcome: "fetched",
      stored: 1,
    });
    // Stored, but not scanned yet: still not served.
    expect(await attachmentStatuses(w.db, ana, ids)).toEqual({ [pdf!.id]: "pending" });
    await w.scan();
    expect(await requestAttachments(w.db, ana, ids)).toEqual({ [pdf!.id]: "ready" });

    const { url } = await attachmentDownload(w.db, ana, w.storage, { attachmentId: pdf!.id });
    expect(new URL(url).searchParams.get("disposition")).toMatch(/^attachment/);
    const view = await attachmentDownload(
      w.db,
      ana,
      w.storage,
      { attachmentId: pdf!.id },
      { preview: true },
    );
    expect(new URL(view.url).searchParams.get("disposition")).toMatch(/^inline/);
    // The queue delivers at least once: a repeat stores nothing more.
    expect(await runFetchAttachments(w.db, w.worker, deps(), payload)).toEqual({
      outcome: "skipped",
      stored: 0,
    });
  });

  it("blocks a program that calls itself a document", async () => {
    const [, exe] = await attachmentsOf(ana, personal, "Contract");
    const ids = { attachmentIds: [exe!.id] };
    await requestAttachments(w.db, ana, ids);
    await runFetchAttachments(w.db, w.worker, deps(), await lastRequest());
    expect(await attachmentStatuses(w.db, ana, ids)).toEqual({ [exe!.id]: "blocked" });
  });

  it("retries when Gmail is unavailable, and gives up when Google refuses", async () => {
    const [pdf] = await attachmentsOf(ana, personal, "Slow");
    const ids = { attachmentIds: [pdf!.id] };
    await requestAttachments(w.db, ana, ids);
    const payload = await lastRequest();
    w.gmail.failNext("ana@lift.md", "unavailable");
    await expect(runFetchAttachments(w.db, w.worker, deps(), payload)).rejects.toThrow();
    w.gmail.failNext("ana@lift.md", "refused");
    expect((await runFetchAttachments(w.db, w.worker, deps(), payload)).outcome).toBe("refused");
    expect(await attachmentStatuses(w.db, ana, ids)).toEqual({ [pdf!.id]: "remote" });
  });

  it("keeps a personal mailbox's files from everyone else, the Global Admin included", async () => {
    const [pdf] = await attachmentsOf(ana, personal, "Contract");
    for (const other of [ion, admin]) {
      const calls = [
        () => attachmentStatuses(w.db, other, { attachmentIds: [pdf!.id] }),
        () => requestAttachments(w.db, other, { attachmentIds: [pdf!.id] }),
        () => attachmentDownload(w.db, other, w.storage, { attachmentId: pdf!.id }),
        () =>
          copyAttachment(
            w.db,
            other,
            w.storage,
            { attachmentId: pdf!.id },
            { ownerModule: "files", permission: "files.private", allowedTypes: ["pdf"] },
          ),
      ];
      for (const call of calls) await expect(call()).rejects.toMatchObject({ code: "not_found" });
    }
  });

  it("answers members of a shared inbox, and never mixes messages in one request", async () => {
    const [b] = await attachmentsOf(ion, shared, "Shared");
    expect(await requestAttachments(w.db, ion, { attachmentIds: [b!.id] })).toEqual({
      [b!.id]: "pending",
    });
    const [pdf] = await attachmentsOf(ana, personal, "Contract");
    await expect(
      requestAttachments(w.db, ion, { attachmentIds: [b!.id, pdf!.id] }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("copies a ready attachment to the user's files", async () => {
    const [pdf] = await attachmentsOf(ana, personal, "Contract");
    const { fileId } = await copyAttachment(
      w.db,
      ana,
      w.storage,
      { attachmentId: pdf!.id },
      { ownerModule: "files", permission: "files.private", allowedTypes: ["pdf"] },
    );
    const { rows } = await w.db.execute(sql`
      SELECT owner_module, uploaded_by, upload_status, original_name, object_key
        FROM documents.file WHERE id = ${fileId}`);
    expect(rows[0]).toMatchObject({
      owner_module: "files",
      uploaded_by: ana.userId,
      upload_status: "verified",
      original_name: "contract.pdf",
    });
    expect(w.storage.objects.has((rows[0] as { object_key: string }).object_key)).toBe(true);
  });

  it("keeps file names out of the audit", async () => {
    const { rows } = await w.db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM audit.audit_log
       WHERE after::text LIKE '%contract.pdf%' OR before::text LIKE '%contract.pdf%'`);
    expect(rows[0]!.n).toBe(0);
  });
});
