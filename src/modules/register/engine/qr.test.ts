import { describe, expect, it } from "vitest";

import { labelSheetHtml, LABELS_PER_PAGE, QR_TOKEN_PATTERN, qrToken, qrUrl } from "./qr";

describe("qrToken", () => {
  it("turns 10 bytes into 16 base32 characters", () => {
    expect(qrToken(new Uint8Array(10))).toBe("aaaaaaaaaaaaaaaa");
    expect(qrToken(new Uint8Array(10).fill(255))).toBe("7777777777777777");
    const token = qrToken(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
    expect(token).toMatch(QR_TOKEN_PATTERN);
    expect(token).toBe("aebagbafaydqqcik");
  });

  it("refuses the wrong amount of randomness", () => {
    expect(() => qrToken(new Uint8Array(9))).toThrow();
  });
});

describe("qrUrl", () => {
  it("uses only the origin", () => {
    expect(qrUrl("https://qr.lift.md", "abcdefghijklmnop")).toBe(
      "https://qr.lift.md/e/abcdefghijklmnop",
    );
    expect(qrUrl("https://qr.lift.md/", "abcdefghijklmnop")).toBe(
      "https://qr.lift.md/e/abcdefghijklmnop",
    );
  });
});

describe("labelSheetHtml", () => {
  const label = (n: number) => ({
    internalCode: `L-${String(n).padStart(6, "0")}`,
    address: `str. Dacia ${n}, Chișinău`,
    entrance: "2",
    qrSvg: "<svg></svg>",
  });

  it("puts 24 labels on a page and starts a new page after that", () => {
    const html = labelSheetHtml(
      Array.from({ length: LABELS_PER_PAGE + 1 }, (_, i) => label(i + 1)),
      { entrance: "Scara", phone: "+373 22 000 000", lang: "ro" },
    );
    expect(html.match(/class="page"/g)).toHaveLength(2);
    expect(html.match(/class="label"/g)).toHaveLength(25);
    expect(html).toContain("L-000025");
    expect(html).toContain("+373 22 000 000");
    expect(html).not.toMatch(/<script|https?:\/\/(?!qr)/);
  });

  it("escapes register text", () => {
    const html = labelSheetHtml([{ ...label(1), address: `<img src=x onerror="a">` }], {
      entrance: "Scara",
      phone: null,
      lang: "ro",
    });
    expect(html).toContain("&lt;img src=x onerror=&quot;a&quot;&gt;");
    expect(html).not.toContain("<img");
  });
});
