import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Sales > Leads and Offers: the board (demo opportunities in every column)
 * and the same opportunities as a list.
 */

const filterBar = ({ page }: ShotContext) => page.locator('main [data-slot="filter-bar"]').first();
const firstCard = ({ page }: ShotContext) => page.getByTestId("kanban-card").first();

export const salesShots: readonly ShotDefinition[] = [
  {
    article: "sales",
    id: "board",
    path: () => "/sales",
    prepare: async ({ page }) => {
      await page.getByTestId("kanban-card").first().waitFor();
    },
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("button", { name: c.label("sales.newLead"), exact: true }),
      },
      { n: 2, find: ({ page }) => page.locator('main [data-slot="tabs-list"]').first() },
      { n: 3, find: ({ page }) => page.getByTestId("kanban-column-lead") },
      { n: 4, find: (c) => firstCard(c) },
      { n: 5, find: (c) => firstCard(c).locator("[data-kanban-menu]") },
    ],
  },
  {
    article: "sales",
    id: "list",
    path: () => "/sales?view=list",
    markers: [
      {
        n: 6,
        find: (c) => c.page.locator(`input[aria-label="${c.label("sales.search")}"]`).first(),
      },
      {
        n: 7,
        find: (c) =>
          filterBar(c).getByRole("button", { name: c.label("sales.stage"), exact: true }),
      },
      { n: 8, find: ({ page }) => page.locator("main table tbody tr").first() },
    ],
  },
];
