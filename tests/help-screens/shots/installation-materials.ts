import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Installation > Material Requests on the Ordered tab (the demo's partly
 * received project request), and that request's page.
 */
const ORDERED = "/installation/materials?tab=ordered";

/** A Card by its title. */
const card = ({ page }: ShotContext, title: string) =>
  page.locator('section[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });

export const installationMaterialsShots: readonly ShotDefinition[] = [
  {
    article: "installation-materials",
    id: "list",
    path: () => ORDERED,
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("heading", {
            level: 1,
            name: c.label("procurement.requests.materialsTitle"),
          }),
      },
      { n: 2, find: ({ page }) => page.getByRole("tablist").first() },
      {
        n: 3,
        find: (c) =>
          c.page
            .getByRole("region", {
              name: c.label("procurement.requests.tabs.ordered"),
              exact: true,
            })
            .locator("tbody tr")
            .first(),
      },
    ],
  },
  {
    article: "installation-materials",
    id: "request",
    path: () => ORDERED,
    prepare: async (c) => {
      await c.page.locator("a[data-row-link]:visible").first().click();
      await card(c, c.label("procurement.request.details")).waitFor();
    },
    markers: [
      { n: 4, find: (c) => card(c, c.label("procurement.request.details")) },
      {
        n: 5,
        find: (c) =>
          c.page.getByRole("region", { name: c.label("procurement.request.lines"), exact: true }),
      },
    ],
  },
];
