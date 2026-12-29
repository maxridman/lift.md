import { describe, expect, it } from "vitest";

import { mailboxName, senderText } from "./mailbox-name";

describe("mailboxName", () => {
  it("calls a personal mailbox by its address", () => {
    expect(mailboxName({ address: "ana@lift.md", displayName: null })).toBe("ana@lift.md");
  });

  it("calls a shared inbox by its name", () => {
    expect(mailboxName({ address: "office@lift.md", displayName: "Office" })).toBe("Office");
  });
});

describe("senderText", () => {
  it("adds the address to a name", () => {
    expect(senderText({ address: "office@lift.md", label: "Office" })).toBe(
      "Office <office@lift.md>",
    );
  });

  it("writes an address without a name once", () => {
    expect(senderText({ address: "ana@lift.md", label: "ana@lift.md" })).toBe("ana@lift.md");
  });
});
