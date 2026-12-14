/**
 * Where the background map comes from (ADR-071). Two MapLibre style URLs,
 * light and dark, set by MAP_STYLE_LIGHT_URL and MAP_STYLE_DARK_URL. When
 * MAP_TILES_KEY names the self-hosted Moldova file in the bucket (phase 6),
 * they default to the app's own style routes; otherwise to OpenFreeMap's
 * public styles. An explicit style URL wins over both. The origins they name are added to the
 * page CSP (connect-src and img-src), so the browser may fetch tiles, label
 * fonts and icons from there and from nowhere else.
 */
export const DEFAULT_MAP_STYLES = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
} as const;

export interface MapStyles {
  readonly light: string;
  readonly dark: string;
}

function httpUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value.startsWith("/")) return value;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** The app's own styles over the self-hosted tiles (`/api/v1/map/style/{flavor}`). */
export const SELF_HOSTED_MAP_STYLES = {
  light: "/api/v1/map/style/light",
  dark: "/api/v1/map/style/dark",
} as const;

/** The configured styles; a missing or non-http value falls back to the default. */
export function mapStyles(source: Record<string, string | undefined>): MapStyles {
  const fallback = source.MAP_TILES_KEY ? SELF_HOSTED_MAP_STYLES : DEFAULT_MAP_STYLES;
  return {
    light: httpUrl(source.MAP_STYLE_LIGHT_URL) ?? fallback.light,
    dark: httpUrl(source.MAP_STYLE_DARK_URL) ?? fallback.dark,
  };
}

/** Distinct absolute origins of the styles, for the CSP. Same-origin paths add nothing. */
export function mapOrigins(styles: MapStyles): string[] {
  const origins = new Set<string>();
  for (const value of [styles.light, styles.dark]) {
    if (value.startsWith("/")) continue;
    origins.add(new URL(value).origin);
  }
  return [...origins];
}
