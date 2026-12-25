import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { attachmentParts, parseMessage, partOf } from "./parse-message";

const fixture = (name: string) =>
  readFileSync(join(__dirname, "../../../../tests/fixtures/mail", name));
const RECEIVED = Date.UTC(2026, 11, 5, 9, 0);
const parse = (name: string, labelIds = ["INBOX", "UNREAD"], mailboxAddress = "office@lift.md") =>
  parseMessage({ raw: fixture(name), labelIds, internalDate: RECEIVED, mailboxAddress });

describe("parseMessage", () => {
  it("reads a Romanian UTF-8 quoted-printable message", async () => {
    const m = await parse("ro-utf8-qp.eml");
    expect(m.subject).toBe("Lift oprit în blocul 3");
    expect(m.fromName).toBe("Ion Rusă");
    expect(m.bodyText).toContain("Vă rugăm să trimiteți un tehnician");
    expect(m.rfcMessageId).toBe("ro-1@client.md");
    expect(m.sentAt.toISOString()).toBe("2026-11-30T07:15:00.000Z");
    expect(m.direction).toBe("in");
    expect(m).toMatchObject({ unread: true, trashed: false, bodyHtml: null });
    expect(m.snippet.startsWith("Bună ziua, Liftul")).toBe(true);
    expect(m.participants).toEqual([
      { role: "from", position: 0, address: "ion.rusu@client.md", name: "Ion Rusă" },
      { role: "to", position: 0, address: "office@lift.md", name: "Office" },
      { role: "to", position: 1, address: "ana@lift.md", name: "Ana" },
      { role: "cc", position: 0, address: "ion.rusu@client.md", name: null },
    ]);
  });

  it("reads Russian windows-1251 headers and a KOI8-R body", async () => {
    const m = await parse("ru-1251-koi8.eml");
    expect(m.subject).toBe("Счёт за ноябрь");
    expect(m.fromName).toBe("Ольга");
    expect(m.bodyText).toContain("Пришлите, пожалуйста, акт.");
  });

  it("keeps inline images by cid and remote images only as data, and drops style sheets", async () => {
    const m = await parse("html-inline-image.eml");
    expect(m.bodyHtml).toContain('data-cid="photo1@client"');
    expect(m.bodyHtml).toContain('data-remote-src="https://track.example/pixel.gif"');
    expect(m.bodyHtml).not.toMatch(/\ssrc="https:/);
    expect(m.bodyHtml).not.toContain("<style");
    expect(m.bodyHtml).toContain('href="https://client.md/report"');
    expect(m.bodyHtml).toContain('rel="noopener noreferrer nofollow"');
    expect(m.bodyText).toContain("See the photo:");
    expect(m.bodyText).not.toContain("track.example");
    expect(m.attachments).toEqual([
      expect.objectContaining({
        part: 0,
        filename: "cabin.png",
        mimeType: "image/png",
        contentId: "photo1@client",
        state: "remote",
      }),
    ]);
  });

  it("lists a forwarded message as an attachment and blocks programs; sent by the mailbox is out", async () => {
    const m = await parse("forwarded.eml", ["SENT"], "ana@lift.md");
    expect(m.direction).toBe("out");
    expect(m.bodyText).toContain("See below.");
    expect(m.attachments.map((a) => [a.filename, a.state])).toEqual([
      ["oferta.eml", "remote"],
      ["setup.exe", "blocked"],
    ]);
    const parts = await attachmentParts(fixture("forwarded.eml"), [1, 9]);
    expect(parts.get(1)?.subarray(0, 2).toString()).toBe("MZ");
    expect([...parts.keys()]).toEqual([1]);
    expect([partOf("part:3"), partOf("ANGjdJ"), partOf(null)]).toEqual([3, null, null]);
  });

  it("makes hostile HTML inert", async () => {
    const m = await parse("xss.eml");
    const html = m.bodyHtml ?? "";
    for (const bad of [
      "<script",
      "onerror",
      "onload",
      "onclick",
      "javascript:",
      "JaVaScRiPt",
      "data:text",
      "<iframe",
      "<form",
      "<input",
      "<svg",
      "<object",
      "<embed",
      "<meta",
      "<base",
      "<link",
      "expression(",
      "url(",
      "xlink",
    ]) {
      expect(html.toLowerCase()).not.toContain(bad.toLowerCase());
    }
    expect(html).toContain("safe text");
    expect(html).toContain("color:red");
    // A header can't smuggle a line break into the subject.
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.bodyText).not.toContain("alert(1)");
  });

  it("uses Gmail's receive time when the Date header is missing or in the future", async () => {
    const raw = Buffer.from("From: a@b.md\r\nDate: Sat, 01 Jan 2050 00:00:00 +0000\r\n\r\nhi");
    const future = await parseMessage({
      raw,
      labelIds: [],
      internalDate: RECEIVED,
      mailboxAddress: "x@lift.md",
    });
    expect(future.sentAt.getTime()).toBe(RECEIVED);
    const none = await parseMessage({
      raw: Buffer.from("Subject: x\r\n\r\nhi"),
      labelIds: ["TRASH"],
      internalDate: RECEIVED,
      mailboxAddress: "x@lift.md",
    });
    expect(none).toMatchObject({ sentAt: new Date(RECEIVED), trashed: true, participants: [] });
  });

  it("caps bodies at 1 MB and describes a 30 MB attachment as too large", async () => {
    const big = Buffer.alloc(30 * 1024 * 1024, 7)
      .toString("base64")
      .replace(/.{76}/g, "$&\r\n");
    const raw = Buffer.from(
      "From: a@b.md\r\nSubject: big\r\nMIME-Version: 1.0\r\n" +
        'Content-Type: multipart/mixed; boundary="B"\r\n\r\n' +
        `--B\r\nContent-Type: text/plain\r\n\r\n${"x".repeat(2 * 1024 * 1024)}\r\n` +
        '--B\r\nContent-Type: application/zip; name="big.zip"\r\n' +
        `Content-Disposition: attachment; filename="big.zip"\r\nContent-Transfer-Encoding: base64\r\n\r\n${big}\r\n--B--\r\n`,
    );
    const m = await parseMessage({
      raw,
      labelIds: [],
      internalDate: RECEIVED,
      mailboxAddress: "x@lift.md",
    });
    expect(Buffer.byteLength(m.bodyText)).toBeLessThanOrEqual(1024 * 1024);
    expect(m.attachments[0]).toMatchObject({ filename: "big.zip", state: "too_large" });
    expect(m.attachments[0]!.sizeBytes).toBe(30 * 1024 * 1024);
  }, 30_000);

  it("strips NUL bytes and direction overrides, keeps only absolute links", async () => {
    const raw = Buffer.from(
      "From: =?UTF-8?Q?Ion_=E2=80=AEtxt.exe?= <a@b.md>\r\nSubject: Pay\u202Efdp.exe\r\n" +
        'MIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n<p>a\u0000b</p><a href="/admin/users">in-app</a><a href="https://ok.md">ok</a>\r\n',
    );
    const m = await parseMessage({
      raw,
      labelIds: [],
      internalDate: RECEIVED,
      mailboxAddress: "x@lift.md",
    });
    expect(m.bodyHtml).not.toContain("\u0000");
    expect(m.bodyText).not.toContain("\u0000");
    expect(m.subject).not.toContain("\u202E");
    expect(m.fromName).not.toContain("\u202E");
    expect(m.bodyHtml).not.toContain('href="/admin');
    expect(m.bodyHtml).toContain('href="https://ok.md"');
  });
});
