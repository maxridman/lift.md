import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

/** Raw colours and pixel values may live only in the token files (DESIGN-SYSTEM 2). */
const ALLOWED = new Set(
  ["tokens.css", "theme.css", "fonts.css", "brand.css", "flatpickr.css"].map((file) =>
    path.join("src", "ui", "theme", file),
  ),
);
const RAW = /#[0-9a-f]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|oklch)\(|\b\d+(?:\.\d+)?px\b/i;

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(full);
    return entry.name.endsWith(".css") ? [full] : [];
  });
}

describe("CSS token guard", () => {
  it("finds raw colour or px values only in the token files", () => {
    const offenders = cssFiles("src")
      .filter((file) => !ALLOWED.has(file))
      .flatMap((file) =>
        readFileSync(file, "utf8")
          .split("\n")
          .map((line, index) => ({ file, line: index + 1, text: line }))
          .filter(({ text }) => RAW.test(text) && !text.trim().startsWith("/*")),
      );
    expect(offenders).toEqual([]);
  });
});
