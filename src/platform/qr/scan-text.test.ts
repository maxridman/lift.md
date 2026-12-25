import { scannedTarget } from "./scan-text";

const ORIGINS = ["https://qr.lift.md", "https://crm.lift.md"];

describe("scannedTarget", () => {
  it("opens our own sticker links, by their token only", () => {
    expect(scannedTarget("https://qr.lift.md/e/abcdefghijklmnop", ORIGINS)).toEqual({
      kind: "sticker",
      path: "/e/abcdefghijklmnop",
    });
    expect(scannedTarget(" https://crm.lift.md/e/abcdefghij234567 ", ORIGINS)).toEqual({
      kind: "sticker",
      path: "/e/abcdefghij234567",
    });
  });

  it("reads a lift code", () => {
    expect(scannedTarget("L10001", ORIGINS)).toEqual({ kind: "code", code: "L10001" });
    expect(scannedTarget("p10002", ORIGINS)).toEqual({ kind: "code", code: "P10002" });
    expect(scannedTarget("L-000123", ORIGINS)).toBeNull();
  });

  it("refuses anything else", () => {
    for (const text of [
      "https://evil.example/e/abcdefghijklmnop",
      "https://qr.lift.md.evil.example/e/abcdefghijklmnop",
      "http://qr.lift.md/e/abcdefghijklmnop",
      "https://qr.lift.md/e/ABCDEFGHIJKLMNOP",
      "https://qr.lift.md/e/abcdefghijklmnop/extra",
      "https://qr.lift.md/e/abcdefghijklmnop?next=//evil",
      "https://user@qr.lift.md/e/abcdefghijklmnop",
      "javascript:alert(1)",
      "L-12",
      "",
      "x".repeat(3000),
    ]) {
      expect(scannedTarget(text, ORIGINS)).toBeNull();
    }
  });
});
