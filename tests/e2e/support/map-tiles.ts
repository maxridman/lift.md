import type { BrowserContext, Page } from "@playwright/test";

/**
 * Serves a plain background in place of the public map styles (ADR-071), so
 * map specs don't depend on tiles.openfreemap.org being reachable.
 */
export async function stubMapTiles(target: Page | BrowserContext): Promise<void> {
  const style = (background: string) =>
    JSON.stringify({
      version: 8,
      glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
      sources: {},
      layers: [{ id: "bg", type: "background", paint: { "background-color": background } }],
    });
  await target.route("https://tiles.openfreemap.org/styles/**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: style(route.request().url().includes("dark") ? "#2b2e33" : "#eef0ec"),
    }),
  );
  await target.route("https://tiles.openfreemap.org/fonts/**", (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
}
