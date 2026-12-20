import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Administration > Backups. The demo environment may have no archive
 * connected, so the state alert can be any of its four kinds and the list
 * may be empty; the markers stay on the alerts and the table frame.
 */
const alerts = ({ page }: ShotContext) => page.locator('main [data-slot="alert"]');

export const backupsShots: readonly ShotDefinition[] = [
  {
    article: "backups",
    id: "page",
    path: () => "/admin/backups",
    markers: [
      {
        n: 1,
        find: (c) =>
          alerts(c)
            .filter({ hasNotText: c.label("backups.sealedHint") })
            .first(),
      },
      {
        n: 2,
        find: (c) =>
          alerts(c)
            .filter({ hasText: c.label("backups.sealedHint") })
            .first(),
      },
      { n: 3, find: ({ page }) => page.locator('main [data-slot="data-table"]').first() },
    ],
  },
];
