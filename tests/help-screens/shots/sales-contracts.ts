import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Sales > Sales Contracts: the Registered tab (the demo contract Legal
 * registered, with a milestone still open to change) and that contract.
 */

const REGISTERED = "/sales/contracts?tab=registered";

const pageHeader = ({ page }: ShotContext) =>
  page
    .locator("main header")
    .filter({ has: page.locator("h1") })
    .first();
const milestonesCard = (c: ShotContext) =>
  c.page
    .locator('main section[data-slot="card"]')
    .filter({
      has: c.page.getByRole("heading", {
        name: c.label("sales.contracts.milestonesTitle"),
        exact: true,
      }),
    })
    .first();

export const salesContractsShots: readonly ShotDefinition[] = [
  {
    article: "sales-contracts",
    id: "list",
    path: () => REGISTERED,
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("sales.contracts.newContract"), exact: true }),
      },
      { n: 2, find: ({ page }) => page.locator('main [data-slot="tabs-list"]').first() },
      { n: 3, find: ({ page }) => page.locator("main table tbody tr").first() },
      {
        n: 4,
        find: (c) =>
          c.page
            .getByRole("button", { name: c.label("sales.contracts.editMilestones"), exact: true })
            .first(),
      },
    ],
  },
  {
    article: "sales-contracts",
    id: "contract",
    path: () => REGISTERED,
    prepare: async (c) => {
      await c.page.locator('main a[href*="/sales/contracts/"]:visible').first().click();
      await milestonesCard(c).waitFor();
    },
    markers: [
      { n: 5, find: (c) => pageHeader(c) },
      {
        n: 6,
        find: (c) =>
          c.page
            .locator('main section[data-slot="card"]')
            .filter({ hasText: c.label("sales.contracts.origin") })
            .first(),
      },
      { n: 7, find: (c) => milestonesCard(c) },
    ],
  },
];
