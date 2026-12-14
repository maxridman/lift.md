import { readFileSync } from "node:fs";
import { join } from "node:path";

import { logger } from "@/platform/logger";

/*
 * The brand fonts (Inter, Space Grotesk 700; ADR-050) as `@font-face` rules
 * with the woff2 files inlined as data URIs, for HTML that the PDF renderer
 * (Gotenberg) prints without loading anything. Taken from the same
 * @fontsource packages the CRM UI uses (src/ui/theme/fonts.css), limited to
 * the Latin, Latin Extended (Romanian) and Cyrillic subsets. Server-only.
 * Read once and cached; if a file can't be read, that document falls back
 * to system fonts, a warning is logged and the next call tries again.
 * Needs the packages on disk under `<cwd>/node_modules` (direct dependencies,
 * so pnpm links them there): the worker image (build stage) has them; the
 * Next standalone web image does not, so call it from the worker only. Paths
 * are built at run time (no `require.resolve`), so the web build doesn't
 * try to bundle the CSS and font files.
 */

const SOURCES = [
  {
    pkg: "@fontsource-variable/inter",
    css: "wght.css",
    files: [
      "inter-latin-wght-normal.woff2",
      "inter-latin-ext-wght-normal.woff2",
      "inter-cyrillic-wght-normal.woff2",
    ],
  },
  {
    pkg: "@fontsource/space-grotesk",
    css: "latin-700.css",
    files: ["space-grotesk-latin-700-normal.woff2"],
  },
  {
    pkg: "@fontsource/space-grotesk",
    css: "latin-ext-700.css",
    files: ["space-grotesk-latin-ext-700-normal.woff2"],
  },
] as const;

let cached: string | undefined;

/** Keeps the `@font-face` blocks of `css` whose file is wanted, inlining each file. */
export function inlineFontFaces(
  css: string,
  wanted: readonly string[],
  read: (file: string) => Buffer,
): string {
  const blocks = css.match(/@font-face\s*{[^}]*}/g) ?? [];
  return blocks
    .flatMap((block) => {
      const file = /url\(\.\/files\/([^)]+)\)/.exec(block)?.[1];
      if (!file || !wanted.includes(file)) return [];
      const data = read(file).toString("base64");
      return [
        block.replace(/src:[^;]+;/, `src: url(data:font/woff2;base64,${data}) format("woff2");`),
      ];
    })
    .join("\n");
}

/** `@font-face` CSS for the brand fonts, or "" when the packages can't be read. */
export function brandFontCss(): string {
  if (cached !== undefined) return cached;
  try {
    const root = join(process.cwd(), "node_modules");
    const css = SOURCES.map(({ pkg, css, files }) => {
      const dir = join(root, pkg);
      return inlineFontFaces(readFileSync(join(dir, css), "utf8"), files, (f) =>
        readFileSync(join(dir, "files", f)),
      );
    }).join("\n");
    cached = css;
    return css;
  } catch (err) {
    logger().warn({ err }, "brand fonts unavailable; documents use system fonts");
    return "";
  }
}
