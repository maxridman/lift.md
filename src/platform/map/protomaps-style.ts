import { layers, namedFlavor } from "@protomaps/basemaps";

/**
 * The MapLibre style over the self-hosted Moldova tiles (ADR-071 phase 6),
 * built on the server by `GET /api/v1/map/style/{flavor}`. Tiles come from
 * the app's own tiles route through the `pmtiles://` protocol the map
 * registers; label fonts and icons are served from `public/map/`. Every URL
 * is on the app's origin, so the map makes no request to a third party.
 */
export type MapFlavor = "light" | "dark";

export const MAP_FLAVORS: readonly MapFlavor[] = ["light", "dark"];

/** Label languages the basemap knows that the app speaks; ro matches local signage. */
export const MAP_LANGS = ["ro", "ru", "en"] as const;
export type MapLang = (typeof MAP_LANGS)[number];

const SOURCE = "protomaps";
const ATTRIBUTION =
  '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>';

export interface ProtomapsStyleInput {
  flavor: MapFlavor;
  /** The app's origin, e.g. https://crm.lift.md (MapLibre needs absolute URLs). */
  origin: string;
  lang: MapLang;
  /** Names the file (its object key), so a new file never mixes with cached ranges of the old one. */
  version: string;
}

export function protomapsStyle(input: ProtomapsStyleInput) {
  const { flavor, origin } = input;
  return {
    version: 8 as const,
    glyphs: `${origin}/map/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/map/sprites/v4/${flavor}`,
    sources: {
      [SOURCE]: {
        type: "vector" as const,
        url: `pmtiles://${origin}/api/v1/map/tiles?v=${encodeURIComponent(input.version)}`,
        attribution: ATTRIBUTION,
      },
    },
    layers: layers(SOURCE, namedFlavor(flavor), { lang: input.lang }),
  };
}
