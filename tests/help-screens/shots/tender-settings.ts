import type { ShotContext, ShotDefinition } from "../shots";

/* Administration > Settings > Tenders: what the daily read of MTender looks for. */

const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .first();

export const tenderSettingsShots: readonly ShotDefinition[] = [
  {
    article: "tender-settings",
    id: "settings",
    path: () => "/procurement/tenders/settings",
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("tenders.settings.runNow"), exact: true }),
      },
      { n: 2, find: (c) => card(c, c.label("tenders.settings.lastRun")) },
      { n: 3, find: (c) => card(c, c.label("tenders.settings.general")) },
      {
        n: 4,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("tenders.settings.addRule"), exact: true }),
      },
      { n: 5, find: ({ page }) => page.locator("main table tbody tr").first() },
    ],
  },
];
