import { describe, expect, it } from "vitest";

import { protomapsStyle } from "./protomaps-style";

const ORIGIN = "https://crm.example.test";

function fontsOf(layers: readonly unknown[]): Set<string> {
  const fonts = new Set<string>();
  const walk = (value: unknown) => {
    // The Devanagari font is only picked for labels in that script (none in Moldova).
    if (typeof value === "string" && value.startsWith("Noto Sans") && !value.includes("Devanagari"))
      fonts.add(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  for (const layer of layers) walk((layer as { layout?: unknown }).layout);
  return fonts;
}

describe("protomapsStyle", () => {
  it("reads tiles, fonts and icons only from the app's own origin", () => {
    const style = protomapsStyle({
      flavor: "light",
      origin: ORIGIN,
      lang: "ro",
      version: "map/m.pmtiles",
    });
    expect(style.sources.protomaps.url).toBe(
      `pmtiles://${ORIGIN}/api/v1/map/tiles?v=map%2Fm.pmtiles`,
    );
    expect(style.glyphs).toBe(`${ORIGIN}/map/fonts/{fontstack}/{range}.pbf`);
    expect(style.sprite).toBe(`${ORIGIN}/map/sprites/v4/light`);
    // Only the attribution links leave the app (they open in a new tab, nothing loads).
    const source = { ...style.sources.protomaps, attribution: "" };
    expect(JSON.stringify({ ...style, sources: { protomaps: source } })).not.toMatch(
      /https?:\/\/(?!crm\.example\.test)/,
    );
  });

  it("uses the dark icons for the dark flavor and labels in the asked language", () => {
    const style = protomapsStyle({
      flavor: "dark",
      origin: ORIGIN,
      lang: "ru",
      version: "map/m.pmtiles",
    });
    expect(style.sprite).toBe(`${ORIGIN}/map/sprites/v4/dark`);
    expect(JSON.stringify(style.layers)).toContain("name:ru");
  });

  it("only needs the fonts shipped in public/map/fonts", () => {
    const fonts = fontsOf(
      protomapsStyle({ flavor: "light", origin: ORIGIN, lang: "ro", version: "map/m.pmtiles" })
        .layers,
    );
    expect(fonts.size).toBeGreaterThan(0);
    for (const font of fonts) {
      expect(["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"]).toContain(font);
    }
  });
});
