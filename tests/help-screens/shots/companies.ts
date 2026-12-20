import type { ShotDefinition } from "../shots";

/*
 * Register > Company Search. The demo data may hold no state register copy,
 * so the shot shows the search field and the results area before a search.
 */
export const companiesShots: readonly ShotDefinition[] = [
  {
    article: "companies",
    id: "search",
    path: () => "/register/companies",
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page
            .locator(`main input[aria-label="${c.label("register.companySearch.placeholder")}"]`)
            .first(),
      },
      { n: 2, find: ({ page }) => page.locator('main [data-slot="data-table"]').first() },
    ],
  },
];
