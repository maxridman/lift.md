import { describe, expect, it } from "vitest";

import { previewZpl } from "./zpl-preview";

const label = [
  "^XA",
  "^CI28",
  "^PW560",
  "^LL256",
  "^FO16,26^BQN,2,7^FDMA,https://qr.lift.md/e/abcdefghijklmnop^FS",
  "^FO240,22^A0N,40,40^FDL-000123^FS",
  "^FO240,76^A0N,24,24^FDstr. Mare 1, Chișinău^FS",
  "^XZ",
].join("\n");

describe("previewZpl (what the demo printer shows)", () => {
  it("draws each label with its size, texts and QR code", () => {
    const [one, ...rest] = previewZpl(`${label}\n${label}\n`);
    expect(rest).toHaveLength(1);
    expect(one!.width).toBe(560);
    expect(one!.height).toBe(256);
    expect(one!.texts).toEqual([
      { x: 240, y: 22, size: 40, text: "L-000123" },
      { x: 240, y: 76, size: 24, text: "str. Mare 1, Chișinău" },
    ]);
    const qr = one!.qrs[0]!;
    expect(qr).toMatchObject({
      x: 16,
      y: 26,
      scale: 7,
      data: "https://qr.lift.md/e/abcdefghijklmnop",
    });
    expect(qr.rows).toHaveLength(qr.rows[0]!.length);
    expect(qr.rows[0]!.startsWith("1111111")).toBe(true);
  });

  it("uses the default size without ^PW or ^LL and skips what it doesn't draw", () => {
    const [one] = previewZpl("^XA^MTT^FO1,2^GB10,10,1^FS^FO5,6^A0N,20,20^FDHi^FS^XZ");
    expect(one).toMatchObject({ width: 560, height: 256, qrs: [] });
    expect(one!.texts).toEqual([{ x: 5, y: 6, size: 20, text: "Hi" }]);
  });

  it("ignores status queries and stops at 100 labels", () => {
    expect(previewZpl("~HQES")).toEqual([]);
    expect(previewZpl("^XA^XZ".repeat(150))).toHaveLength(100);
  });
});
