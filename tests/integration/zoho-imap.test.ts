import { randomUUID } from "node:crypto";

import { ImapFlow } from "imapflow";

import { createZohoGateway } from "../../src/integrations/zoho/zoho";

/**
 * The Zoho adapter against a real IMAP server (Dovecot, ADR-112). Set
 * IMAP_TEST_URL and IMAP_TEST_PASSWORD (docs/TESTING.md); any user name works,
 * so every run gets an empty mailbox of its own.
 */
const url = process.env.IMAP_TEST_URL ? new URL(process.env.IMAP_TEST_URL) : null;
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!url)("Zoho IMAP", () => {
  const imap = { host: url?.hostname ?? "", port: Number(url?.port) };
  const gateway = createZohoGateway({
    imap,
    smtp: { host: "127.0.0.1", port: 1 },
    testServer: true,
  });
  const password = process.env.IMAP_TEST_PASSWORD ?? "";
  const address = `t-${randomUUID()}@test.md`;
  const session = gateway.open({ address, password });
  const other = new ImapFlow({
    ...imap,
    secure: true,
    tls: { rejectUnauthorized: false },
    auth: { user: address, pass: password },
    logger: false,
  });
  const since = new Date(Date.now() - 30 * DAY);
  const mail = (id: string, extra = "") =>
    Buffer.from(
      `Message-ID: <${id}@x.md>\r\nFrom: Ion <ion@x.md>\r\nTo: ${address}\r\n` +
        `X-Note: private\r\n${extra}Subject: Lift ${id}\r\nDate: Mon, 28 Dec 2026 10:00:00 +0200\r\n\r\nText ${id}\r\n`,
    );

  beforeAll(async () => {
    await other.connect();
    await other.append("INBOX", mail("one"), ["\\Seen"], new Date());
    await other.append("INBOX", mail("two"), [], new Date());
    await other.append("INBOX", mail("old"), [], new Date(Date.now() - 90 * DAY));
    await other.mailboxCreate("Projects/Alba");
    await other.append("Projects/Alba", mail("three", "References: <r1@x.md>\r\n <r2@x.md>\r\n"));
  });
  afterAll(async () => {
    await session.close();
    await other.logout();
  });

  it("lists the folders with their roles, without drafts and spam", async () => {
    const folders = await session.folders();
    const role = (path: string) => folders.find((f) => f.path === path)?.role;
    expect(role("INBOX")).toBe("inbox");
    expect(role("Projects/Alba")).toBeNull();
    expect(folders.map((f) => f.path)).not.toEqual(expect.arrayContaining(["Drafts"]));
    expect(folders.some((f) => /junk|spam|draft/i.test(f.path))).toBe(false);
  });

  it("lists what came since a day, with the read mark and time", async () => {
    const { uidValidity, messages } = await session.list("INBOX", since);
    expect(uidValidity).toMatch(/^\d+$/);
    expect(messages.map((m) => m.seen)).toEqual([true, false]);
    expect(Math.abs(messages[0]!.internalDate - Date.now())).toBeLessThan(DAY);
    expect(messages[0]!.size).toBe(mail("one").length);
  });

  it("answers only the headers a message is filed by", async () => {
    const { uidValidity, messages } = await session.list("Projects/Alba", since);
    const uid = messages[0]!.uid;
    const headers = await session.headers("Projects/Alba", uidValidity, [uid, uid + 100]);
    expect([...headers.keys()]).toEqual([uid]);
    const text = headers.get(uid)!.toString();
    expect(text).toMatch(/Message-ID: <three@x\.md>/i);
    expect(text).toContain("<r2@x.md>");
    expect(text).not.toContain("X-Note");
  });

  it("reads a whole message and leaves it unread", async () => {
    const { uidValidity, messages } = await session.list("INBOX", since);
    const uid = messages[1]!.uid;
    expect(await session.raw("INBOX", uidValidity, uid)).toEqual(mail("two"));
    expect((await session.list("INBOX", since)).messages[1]!.seen).toBe(false);
    expect(await session.raw("INBOX", uidValidity, uid + 100)).toBeNull();
    expect(await session.raw("INBOX", "1", uid)).toBeNull();
  });

  it("marks as read and unread", async () => {
    const { uidValidity, messages } = await session.list("INBOX", since);
    const uid = messages[1]!.uid;
    await session.setSeen("INBOX", uidValidity, [uid], true);
    expect((await session.list("INBOX", since)).messages[1]!.seen).toBe(true);
    await session.setSeen("INBOX", uidValidity, [uid], false);
    expect((await session.list("INBOX", since)).messages[1]!.seen).toBe(false);
  });

  it("finds by a header", async () => {
    const found = await session.findByHeader("INBOX", "Message-ID", "<two@x.md>");
    expect(found.messages).toHaveLength(1);
    expect((await session.findByHeader("INBOX", "Message-ID", "<no@x.md>")).messages).toEqual([]);
  });

  it("moves to a folder, made when missing, and tells the new UIDs", async () => {
    const archive = await session.ensureFolder("archive");
    const { uidValidity, messages } = await session.list("INBOX", since);
    const uid = messages[0]!.uid;
    const moved = await session.move("INBOX", uidValidity, [uid], archive);
    const there = await session.list(archive, since);
    expect(moved?.uidValidity).toBe(there.uidValidity);
    expect(moved?.uids.get(uid)).toBe(there.messages[0]!.uid);
    // The time it was received moves along.
    expect(there.messages[0]!.internalDate).toBe(messages[0]!.internalDate);
    expect((await session.list("INBOX", since)).messages).toHaveLength(1);
    expect(await session.move("INBOX", "1", [uid], archive)).toBeNull();
  });

  it("tells a wrong password from a server it can't reach", async () => {
    const wrong = gateway.open({ address, password: "wrong" });
    await expect(wrong.folders()).rejects.toMatchObject({ code: "invalid_grant" });
    await wrong.close();
    const nowhere = createZohoGateway({
      imap: { host: "127.0.0.1", port: 1 },
      smtp: { host: "127.0.0.1", port: 1 },
      testServer: true,
    }).open({ address, password });
    await expect(nowhere.folders()).rejects.toMatchObject({ code: "unavailable" });
    await expect(nowhere.verify()).rejects.toMatchObject({ code: "unavailable" });
    await nowhere.close();
  });

  it("reports a folder that is gone as a fault, not as empty", async () => {
    await expect(session.list("Nothing here", since)).rejects.toMatchObject({
      name: "MailProviderError",
    });
  });
});
