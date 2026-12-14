import { describe, expect, it } from "vitest";

import { DEFAULT_MAP_STYLES, mapOrigins, mapStyles, SELF_HOSTED_MAP_STYLES } from "./style";

describe("mapStyles", () => {
  it("defaults to the public styles when nothing is set", () => {
    expect(mapStyles({})).toEqual(DEFAULT_MAP_STYLES);
  });

  it("uses configured https URLs and same-origin paths", () => {
    expect(
      mapStyles({
        MAP_STYLE_LIGHT_URL: "https://maps.example.test/light.json",
        MAP_STYLE_DARK_URL: "/map/dark.json",
      }),
    ).toEqual({ light: "https://maps.example.test/light.json", dark: "/map/dark.json" });
  });

  it("switches to the self-hosted styles when the tiles file is configured", () => {
    expect(mapStyles({ MAP_TILES_KEY: "map/moldova.pmtiles" })).toEqual(SELF_HOSTED_MAP_STYLES);
    expect(
      mapStyles({ MAP_TILES_KEY: "map/moldova.pmtiles", MAP_STYLE_DARK_URL: "/map/dark.json" }),
    ).toEqual({ light: SELF_HOSTED_MAP_STYLES.light, dark: "/map/dark.json" });
  });

  it("ignores values that are not http(s) URLs", () => {
    expect(
      mapStyles({ MAP_STYLE_LIGHT_URL: "javascript:alert(1)", MAP_STYLE_DARK_URL: "x" }),
    ).toEqual(DEFAULT_MAP_STYLES);
  });
});

describe("mapOrigins", () => {
  it("lists each absolute origin once and skips same-origin paths", () => {
    expect(mapOrigins(DEFAULT_MAP_STYLES)).toEqual(["https://tiles.openfreemap.org"]);
    expect(mapOrigins({ light: "/map/light.json", dark: "/map/dark.json" })).toEqual([]);
    expect(
      mapOrigins({ light: "https://a.example.test/s.json", dark: "https://b.example.test/s.json" }),
    ).toEqual(["https://a.example.test", "https://b.example.test"]);
  });
});
