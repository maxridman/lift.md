import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Register > Register Changes. The demo data may have no state register
 * snapshots, so the markers point at the search, the filter and the table.
 */
const filterBar = ({ page }: ShotContext) => page.locator('main [data-slot="filter-bar"]').first();

export const registerChangesShots: readonly ShotDefinition[] = [
  {
    article: "register-changes",
    id: "changes",
    path: () => "/register/changes",
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.locator(`main input[aria-label="${c.label("register.changes.search")}"]`).first(),
      },
      {
        n: 2,
        find: (c) =>
          filterBar(c).getByRole("button", { name: c.label("register.changes.kind"), exact: true }),
      },
      { n: 3, find: ({ page }) => page.locator('main [data-slot="data-table"]').first() },
    ],
  },
];
