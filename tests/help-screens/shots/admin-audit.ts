import type { ShotContext, ShotDefinition } from "../shots";

/** Administration > Audit: the search, the three filters and the log. */
const filterButton = (c: ShotContext, key: string) =>
  c.page
    .locator('main [data-slot="filter-bar"]')
    .first()
    .getByRole("button", { name: c.label(key), exact: true });

export const adminAuditShots: readonly ShotDefinition[] = [
  {
    article: "admin-audit",
    id: "log",
    path: () => "/admin/audit",
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.locator(`main input[aria-label="${c.label("audit.page.search")}"]`).first(),
      },
      { n: 2, find: (c) => filterButton(c, "audit.page.who") },
      { n: 3, find: (c) => filterButton(c, "audit.page.module") },
      { n: 4, find: (c) => filterButton(c, "audit.page.period") },
      { n: 5, find: ({ page }) => page.locator('main [data-slot="data-table"]').first() },
      {
        n: 6,
        find: (c) =>
          c.page.getByRole("columnheader", { name: c.label("audit.page.object"), exact: true }),
      },
    ],
  },
];
