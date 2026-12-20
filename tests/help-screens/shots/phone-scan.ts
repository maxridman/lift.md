import type { ShotContext, ShotDefinition } from "../shots";

/*
 * The phone page a sticker scan opens when it can't open an elevator. The
 * Unknown Sticker state is shown: the page has no data of its own, so it
 * looks the same on any database, and it follows the URL's language.
 * "Call the office" shows only when the server has SERVICE_PHONE, so the
 * marker takes the whole bottom bar.
 */

const homeLink = (c: ShotContext) =>
  c.page.getByRole("link", { name: c.label("field.home"), exact: true });

export const phoneScanShots: readonly ShotDefinition[] = [
  {
    article: "phone-scan",
    id: "unknown",
    path: () => "/m/scan/unknown",
    prepare: async (c) => {
      await homeLink(c).waitFor();
    },
    markers: [
      { n: 1, find: ({ page }) => page.locator("header h1").first() },
      { n: 2, find: ({ page }) => page.locator('main section[data-slot="card"]').first() },
      { n: 3, find: (c) => homeLink(c).locator("..") },
    ],
  },
];
