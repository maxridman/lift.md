import { describe, expect, it } from "vitest";

import {
  attachmentState,
  capBytes,
  clientLinksOf,
  directionOf,
  flagsOf,
  messageIdOf,
  normalizeAddress,
  participantsOf,
  purgeAfter,
  safeFilename,
  shouldImport,
  snippetOf,
} from "./rules";

describe("mail rules", () => {
  it("imports neither drafts nor spam", () => {
    expect(shouldImport(["INBOX", "UNREAD"])).toBe(true);
    expect(shouldImport(["DRAFT"])).toBe(false);
    expect(shouldImport(["SPAM", "UNREAD"])).toBe(false);
  });

  it("reads unread and trash from labels; spam counts as trash", () => {
    expect(flagsOf(["INBOX", "UNREAD"])).toEqual({ unread: true, trashed: false });
    expect(flagsOf(["TRASH"])).toEqual({ unread: false, trashed: true });
    expect(flagsOf(["SPAM"])).toEqual({ unread: false, trashed: true });
  });

  it("calls a message outgoing when Gmail filed it as sent or the mailbox sent it", () => {
    expect(directionOf(["SENT"], "x@client.md", "ana@lift.md")).toBe("out");
    expect(directionOf(["INBOX"], "ana@lift.md", "Ana@lift.md")).toBe("out");
    expect(directionOf(["INBOX"], "x@client.md", "ana@lift.md")).toBe("in");
    expect(directionOf(["INBOX"], null, "ana@lift.md")).toBe("in");
  });

  it("normalizes addresses and refuses malformed ones", () => {
    expect(normalizeAddress("  Ion.Rusu@Client.MD ")).toBe("ion.rusu@client.md");
    expect(normalizeAddress("no-at-sign")).toBeNull();
    expect(normalizeAddress("a@b")).toBeNull();
    expect(normalizeAddress('"x"@y.md')).toBeNull();
    expect(normalizeAddress(`${"a".repeat(320)}@b.md`)).toBeNull();
    expect(normalizeAddress(null)).toBeNull();
  });

  it("lists participants per role without duplicates, bad addresses or control characters", () => {
    const people = participantsOf({
      from: [{ address: "Ion@Client.md", name: "Ion\u0007 \n Rusu" }],
      to: [
        { address: "ana@lift.md", name: "" },
        { address: "ANA@lift.md", name: "dup" },
        { address: "broken", name: "x" },
        { address: "office@lift.md" },
      ],
    });
    expect(people).toEqual([
      { role: "from", position: 0, address: "ion@client.md", name: "Ion Rusu" },
      { role: "to", position: 0, address: "ana@lift.md", name: null },
      { role: "to", position: 1, address: "office@lift.md", name: null },
    ]);
  });

  it("keeps at most 100 participants a role", () => {
    const to = Array.from({ length: 150 }, (_, i) => ({ address: `p${i}@x.md` }));
    expect(participantsOf({ to })).toHaveLength(100);
  });

  it("blocks programs and refuses oversized attachments", () => {
    expect(attachmentState("act.pdf", "application/pdf", 1000)).toBe("remote");
    expect(attachmentState("setup.EXE", "application/octet-stream", 1000)).toBe("blocked");
    expect(attachmentState("invoice.pdf.js", "text/plain", 10)).toBe("blocked");
    expect(attachmentState("x", "application/x-msdownload", 10)).toBe("blocked");
    expect(attachmentState("big.zip", "application/zip", 30 * 1024 * 1024)).toBe("too_large");
  });

  it("makes file names safe", () => {
    expect(safeFilename("../../etc/passwd", "file")).toBe("passwd");
    expect(safeFilename("C:\\temp\\act<1>.pdf", "file")).toBe("act_1_.pdf");
    expect(safeFilename("...hidden", "file")).toBe("hidden");
    expect(safeFilename("", "attachment-1")).toBe("attachment-1");
    const long = safeFilename(`${"a".repeat(300)}.pdf`, "f");
    expect(long).toHaveLength(255);
    expect(long.endsWith(".pdf")).toBe(true);
  });

  it("links a thread to clients, exact beating domain, never through the mailbox itself", () => {
    const links = clientLinksOf(["ana@lift.md", "ion@client.md", "eva@client.md"], "ana@lift.md", {
      "ana@lift.md": [{ clientId: "self", match: "exact" }],
      "ion@client.md": [{ clientId: "c1", match: "domain" }],
      "eva@client.md": [
        { clientId: "c1", match: "exact" },
        { clientId: "c2", match: "domain" },
      ],
    });
    expect(links).toEqual([
      { clientId: "c1", match: "exact" },
      { clientId: "c2", match: "domain" },
    ]);
  });

  it("dates the purge: 3 years for client mail, 30 days after a disconnect, never for work items", () => {
    const last = Date.UTC(2026, 0, 1);
    const day = 86_400_000;
    expect(
      purgeAfter({
        lastMessageAtMs: last,
        clientLinked: true,
        workItemLinked: false,
        mailboxDisconnectedAtMs: null,
      }),
    ).toBe(last + 1095 * day);
    expect(
      purgeAfter({
        lastMessageAtMs: last,
        clientLinked: false,
        workItemLinked: false,
        mailboxDisconnectedAtMs: last,
      }),
    ).toBe(last + 30 * day);
    expect(
      purgeAfter({
        lastMessageAtMs: last,
        clientLinked: false,
        workItemLinked: false,
        mailboxDisconnectedAtMs: null,
      }),
    ).toBeNull();
    expect(
      purgeAfter({
        lastMessageAtMs: last,
        clientLinked: true,
        workItemLinked: true,
        mailboxDisconnectedAtMs: last,
      }),
    ).toBeNull();
  });

  it("builds snippets, caps bytes without splitting characters, and reads Message-IDs", () => {
    expect(snippetOf("  Bună \n\n ziua  ")).toBe("Bună ziua");
    expect(snippetOf("x".repeat(300))).toHaveLength(200);
    const capped = capBytes("ăăă", 5);
    expect(capped).toBe("ăă");
    expect(Buffer.byteLength(capBytes("я".repeat(1000), 101))).toBeLessThanOrEqual(101);
    expect(messageIdOf(" <abc@mail.gmail.com> ")).toBe("abc@mail.gmail.com");
    expect(messageIdOf("<a>")).toBeNull();
    expect(messageIdOf(undefined)).toBeNull();
  });
});
