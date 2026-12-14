import { describe, expect, it } from "vitest";

import { qrUrl } from "./qr";
import { LABEL_ROLL, labelZpl, labelsZpl, wrapText, zplText } from "./zpl";

const URL = qrUrl("https://qr.lift.md", "abcdefghijklmnop");

describe("LABEL_ROLL", () => {
  it("is 70 x 32 mm at 203 dpi (8 dots per mm)", () => {
    expect(LABEL_ROLL).toMatchObject({
      widthMm: 70,
      heightMm: 32,
      widthDots: 560,
      heightDots: 256,
    });
  });
});

describe("zplText", () => {
  it("removes the ZPL command characters and control characters", () => {
    expect(zplText("bl. 3^FS~JR\u0007 str.\tMare")).toBe("bl. 3 FS JR  str. Mare");
  });

  it("keeps Romanian letters", () => {
    expect(zplText("Ștefan cel Mare și Sfânt, Bălți")).toBe("Ștefan cel Mare și Sfânt, Bălți");
  });
});

describe("wrapText", () => {
  it("wraps on spaces and keeps short text on one line", () => {
    expect(wrapText("str. Mare 1", 20, 2)).toEqual(["str. Mare 1"]);
    expect(wrapText("str. Ion Creangă 45/2, Chișinău", 20, 2)).toEqual([
      "str. Ion Creangă",
      "45/2, Chișinău",
    ]);
  });

  it("cuts a word longer than a line", () => {
    expect(wrapText("Abcdefghijklmnopqrstuvwxyz", 10, 2)).toEqual(["Abcdefghij", "klmnopqrs…"]);
  });

  it("ends the last line with an ellipsis when text is left over", () => {
    expect(wrapText("one two three four five six seven", 10, 2)).toEqual(["one two", "three fou…"]);
  });

  it("returns no lines for blank text", () => {
    expect(wrapText("   ", 10, 2)).toEqual([]);
  });
});

describe("labelZpl", () => {
  it("prints the short golden label exactly", () => {
    expect(
      labelZpl(
        { url: URL, internalCode: "L-000123", address: "str. Mare 1, Chișinău", entrance: "2" },
        { entrance: "Scara", footer: "lift.md · 022 000 000" },
      ),
    ).toBe(
      [
        "^XA",
        "^CI28",
        "^MTT",
        "^PW560",
        "^LL256",
        "^LH0,0",
        "^FO16,26^BQN,2,7^FDMA,https://qr.lift.md/e/abcdefghijklmnop^FS",
        "^FO240,22^A0N,40,40^FDL-000123^FS",
        "^FO240,76^A0N,24,24^FDstr. Mare 1, Chișinău^FS",
        "^FO240,136^A0N,24,24^FDScara 2^FS",
        "^FO240,216^A0N,20,20^FDlift.md · 022 000 000^FS",
        "^XZ",
      ].join("\n"),
    );
  });

  it("wraps a long address to two lines and leaves out an empty entrance", () => {
    const zpl = labelZpl(
      {
        url: URL,
        internalCode: "L-004567",
        address: "bd. Ștefan cel Mare și Sfânt 162/1, bl. 3, Chișinău",
        entrance: null,
      },
      { entrance: "Scara", footer: "lift.md" },
    );
    expect(zpl).toContain("^FO240,76^A0N,24,24^FDbd. Ștefan cel Mare și^FS");
    expect(zpl).toContain("^FO240,102^A0N,24,24^FDSfânt 162/1, bl. 3, Ch…^FS");
    expect(zpl).not.toContain("Scara");
    expect(zpl).toContain("^FO240,216^A0N,20,20^FDlift.md^FS");
  });

  it("cannot be broken out of by data with ZPL commands", () => {
    const zpl = labelZpl(
      { url: URL, internalCode: "L-1^XZ^XA", address: "~JA cancel", entrance: "^FS" },
      { entrance: "Scara", footer: "lift.md" },
    );
    expect(zpl.match(/\^XA/g)).toHaveLength(1);
    expect(zpl.match(/\^XZ/g)).toHaveLength(1);
    expect(zpl).not.toContain("~");
  });

  it("prints an empty field for a blank code and accepts a local http URL", () => {
    const zpl = labelZpl(
      { url: "http://localhost:3000/e/abcd", internalCode: " ", address: "", entrance: " " },
      { entrance: "Scara", footer: "lift.md" },
    );
    expect(zpl).toContain("^FO240,22^A0N,40,40^FD^FS");
    expect(zpl).not.toContain("Scara");
  });

  it("refuses a sticker URL that is not https or carries ZPL characters", () => {
    const texts = { entrance: "Scara", footer: "lift.md" };
    const label = { internalCode: "L-1", address: "a", entrance: null };
    expect(() => labelZpl({ ...label, url: "http://qr.lift.md/e/x" }, texts)).toThrow();
    expect(() => labelZpl({ ...label, url: "https://qr.lift.md/e/a^FS" }, texts)).toThrow();
  });
});

describe("labelsZpl", () => {
  it("joins labels one after another", () => {
    const texts = { entrance: "Scara", footer: "lift.md" };
    const one = { url: URL, internalCode: "L-1", address: "a", entrance: null };
    const zpl = labelsZpl([one, { ...one, internalCode: "L-2" }], texts);
    expect(zpl.match(/\^XA/g)).toHaveLength(2);
    expect(zpl.endsWith("^XZ\n")).toBe(true);
  });
});
