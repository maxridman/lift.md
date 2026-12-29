import { answeredIds, conversationKeyOf, headersOf, labelsOf, messageKeyOf } from "./imap";

const block = (...lines: string[]) => Buffer.from(`${lines.join("\r\n")}\r\n\r\nbody: no\r\n`);
const arrived = { internalDate: 1, size: 10 };

describe("headersOf", () => {
  it("joins folded lines, lowercases names and keeps the first of repeated ones", () => {
    expect(
      headersOf(block("Subject: A long", "\tsubject", "SUBJECT: other", "nonsense", "X:1")),
    ).toEqual({ subject: "A long subject", x: "1" });
  });
});

describe("messageKeyOf", () => {
  const base = ["Message-ID: <a@x.md>", "From: Ion <i@x.md>", "Date: Mon", "Subject: Hello"];

  it("is the same for every copy, however its lines are folded or ordered", () => {
    const a = messageKeyOf(headersOf(block(...base)), arrived);
    const b = messageKeyOf(
      headersOf(block("Subject: Hello", "Date: Mon", "From: Ion\r\n <i@x.md>", base[0]!)),
      { internalDate: 2, size: 99 },
    );
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });

  it("tells apart two messages carrying one Message-ID", () => {
    const other = [...base.slice(0, 3), "Subject: Bye"];
    expect(messageKeyOf(headersOf(block(...base)), arrived)).not.toBe(
      messageKeyOf(headersOf(block(...other)), arrived),
    );
  });

  it("goes by the arrival when there is no Message-ID", () => {
    const h = headersOf(block("From: scanner@x.md", "Subject: Scan"));
    expect(messageKeyOf(h, arrived)).toBe(messageKeyOf(h, arrived));
    expect(messageKeyOf(h, arrived)).not.toBe(messageKeyOf(h, { ...arrived, internalDate: 2 }));
  });
});

describe("conversations", () => {
  it("lists what a message answers, oldest first, without repeats", () => {
    expect(answeredIds({ references: "<r1@x> <r2@x>", "in-reply-to": "<r2@x> <r3@x>" })).toEqual([
      "r1@x",
      "r2@x",
      "r3@x",
    ]);
    expect(answeredIds({})).toEqual([]);
  });

  it("puts an answer with its first message, in whatever order they come", () => {
    const first = conversationKeyOf({ "message-id": "<r1@x>" }, "k1");
    expect(conversationKeyOf({ "message-id": "<r3@x>", references: "<r1@x> <r2@x>" }, "k3")).toBe(
      first,
    );
    expect(conversationKeyOf({ "message-id": "<r2@x>", "in-reply-to": "<r1@x>" }, "k2")).toBe(
      first,
    );
    expect(conversationKeyOf({ "message-id": "<z@x>" }, "k4")).not.toBe(first);
  });

  it("keeps messages without any id apart", () => {
    expect(conversationKeyOf({}, "k1")).not.toBe(conversationKeyOf({}, "k2"));
  });
});

describe("labelsOf", () => {
  it.each([
    [[{ role: "inbox", seen: false }], ["INBOX", "UNREAD"]],
    [[{ role: "inbox", seen: true }], ["INBOX"]],
    [[{ role: "archive", seen: true }], []],
    [[{ role: null, seen: false }], ["UNREAD"]],
    [[{ role: "trash", seen: true }], ["TRASH"]],
    // A copy elsewhere wins over the trash, and one read copy is enough.
    [
      [
        { role: "trash", seen: true },
        { role: "inbox", seen: false },
      ],
      ["INBOX"],
    ],
    // A message to oneself.
    [
      [
        { role: "sent", seen: false },
        { role: "inbox", seen: false },
      ],
      ["INBOX", "SENT"],
    ],
    [[], []],
  ] as const)("%j is %j", (copies, labels) => {
    expect(labelsOf(copies)).toEqual(labels);
  });
});
