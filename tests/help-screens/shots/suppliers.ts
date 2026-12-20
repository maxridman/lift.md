import type { ShotContext, ShotDefinition } from "../shots";

/* Procurement > Suppliers: the demo suppliers; the first active one shows Edit and Archive. */

const editButton = (c: ShotContext) =>
  c.page.getByRole("button", { name: c.label("procurement.suppliers.edit"), exact: true });
/** The first supplier row that is not archived (archived rows have no buttons). */
const firstActiveRow = (c: ShotContext) =>
  c.page
    .locator("main table tbody tr")
    .filter({ has: editButton(c) })
    .first();

export const suppliersShots: readonly ShotDefinition[] = [
  {
    article: "suppliers",
    id: "list",
    path: () => "/procurement/suppliers",
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("procurement.suppliers.new"), exact: true }),
      },
      { n: 2, find: (c) => firstActiveRow(c) },
      { n: 3, find: (c) => firstActiveRow(c).locator("td").nth(4) },
      { n: 4, find: (c) => firstActiveRow(c).getByRole("button").first().locator("..") },
    ],
  },
];
