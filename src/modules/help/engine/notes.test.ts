import { describe, expect, it } from "vitest";

import { cleanNote, linkParts, noteText } from "./notes";

describe("company notes", () => {
  it("keep only the written languages, trimmed", () => {
    expect(cleanNote({ ro: "  Regula ", ru: "   ", en: undefined })).toEqual({ ro: "Regula" });
  });

  it("show the reader's language, else Romanian, else any written one", () => {
    expect(noteText({ ro: "RO", ru: "RU" }, "ru")).toBe("RU");
    expect(noteText({ ro: "RO", ru: "RU" }, "en")).toBe("RO");
    expect(noteText({ en: "EN" }, "ru")).toBe("EN");
  });

  it("turn web addresses into links and leave the rest as text", () => {
    expect(linkParts("See https://lift.md/a?b=1, then call.")).toEqual([
      { kind: "text", text: "See " },
      { kind: "link", text: "https://lift.md/a?b=1", href: "https://lift.md/a?b=1" },
      { kind: "text", text: ", then call." },
    ]);
  });

  it("never link anything but http and https", () => {
    expect(linkParts("javascript:alert(1) ftp://x")).toEqual([
      { kind: "text", text: "javascript:alert(1) ftp://x" },
    ]);
  });

  it("drop a closing bracket or full stop after an address", () => {
    expect(linkParts("(http://a.md/x).")).toEqual([
      { kind: "text", text: "(" },
      { kind: "link", text: "http://a.md/x", href: "http://a.md/x" },
      { kind: "text", text: ")." },
    ]);
  });

  it("leave an address with a user name as text, so it can't hide its real host", () => {
    expect(linkParts("https://bank.md@evil.example/x")).toEqual([
      { kind: "text", text: "https://bank.md@evil.example/x" },
    ]);
  });
});
