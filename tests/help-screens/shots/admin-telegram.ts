import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Administration > Telegram. The demo seed adds two approved groups and two
 * linked staff only when the Telegram settings are present, so the row
 * markers fall back to the whole table when it is empty.
 */
const TABLE = 'main [data-slot="data-table"]';

const routeTabs = (c: ShotContext) =>
  c.page.locator(`nav[aria-label="${c.label("nav.adminTabs")}"]`).first();
const table = ({ page }: ShotContext) => page.locator(TABLE).first();
/** The first row's last cell (its buttons), or the empty table. */
const rowButtons = ({ page }: ShotContext) =>
  page.locator(`${TABLE} tbody tr:first-child td:last-child, ${TABLE}:not(:has(tbody tr))`).first();

export const adminTelegramShots: readonly ShotDefinition[] = [
  {
    article: "admin-telegram",
    id: "groups",
    path: () => "/admin/telegram",
    markers: [
      { n: 1, find: routeTabs },
      { n: 2, find: table },
      { n: 3, find: rowButtons },
    ],
  },
  {
    article: "admin-telegram",
    id: "users",
    path: () => "/admin/telegram/users",
    markers: [
      { n: 4, find: ({ page }) => page.locator('main [data-slot="tabs-list"]').first() },
      { n: 5, find: table },
      { n: 6, find: rowButtons },
    ],
  },
];
