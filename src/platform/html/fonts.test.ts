import { describe, expect, it } from "vitest";

import { brandFontCss, inlineFontFaces } from "./fonts";

describe("inlineFontFaces", () => {
  const css = `@font-face { font-family: 'A'; src: url(./files/a.woff2) format('woff2'); }
@font-face { font-family: 'A'; src: url(./files/b.woff2) format('woff2'); }`;

  it("keeps only the wanted files and inlines them as data URIs", () => {
    const out = inlineFontFaces(css, ["a.woff2"], () => Buffer.from("x"));
    expect(out).toContain("url(data:font/woff2;base64,eA==)");
    expect(out).not.toContain("b.woff2");
    expect(out).not.toContain("./files/");
  });
});

describe("brandFontCss", () => {
  it("embeds Inter and Space Grotesk with nothing left to load", () => {
    const out = brandFontCss();
    expect(out).toContain("Inter Variable");
    expect(out).toContain("Space Grotesk");
    expect(out).not.toContain("./files/");
    expect(out.match(/@font-face/g)).toHaveLength(5);
  });
});
