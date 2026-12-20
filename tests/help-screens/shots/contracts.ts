import type { ShotDefinition, ShotContext } from "../shots";

/** Register > a contract: opened from a client with a running maintenance contract. */
const CLIENTS = "/register/clients?agreement=maintenance";

const pageHeader = ({ page }: ShotContext) =>
  page
    .locator("main header")
    .filter({ has: page.locator("h1") })
    .first();
const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) })
    .first();
const unitsCard = (c: ShotContext) => card(c, c.label("register.contract.units"));

/** First client, its Contracts tab, then its first active servicing contract (with fees to show). */
async function openContract(c: ShotContext) {
  const { page, label } = c;
  await page.locator("main a[data-row-link]:visible").first().click();
  await card(c, label("register.client.details")).waitFor();
  await page.getByRole("tab", { name: label("register.client.contracts") }).click();
  await page
    .locator("main li")
    .filter({ hasText: label("status.contract.active") })
    .filter({ hasText: label("register.contract.kinds.servicing") })
    .locator('a[href*="/register/contracts/"]')
    .first()
    .click();
  await card(c, label("register.contract.details")).waitFor();
}

export const contractsShots: readonly ShotDefinition[] = [
  {
    article: "contracts",
    id: "contract",
    path: () => CLIENTS,
    prepare: openContract,
    markers: [
      { n: 1, find: (c) => pageHeader(c) },
      {
        n: 2,
        find: ({ page, label }) =>
          page.getByRole("button", { name: label("register.contract.terminate"), exact: true }),
      },
      { n: 3, find: (c) => card(c, c.label("register.contract.details")) },
      {
        n: 4,
        find: (c) =>
          unitsCard(c).getByRole("button", { name: c.label("register.contract.attach") }),
      },
      { n: 5, find: (c) => unitsCard(c).locator("li").first() },
      {
        n: 6,
        find: (c) =>
          unitsCard(c)
            .getByRole("button", { name: c.label("register.fee.set"), exact: true })
            .first(),
      },
      { n: 7, find: (c) => unitsCard(c).locator("table").first() },
    ],
  },
  {
    article: "contracts",
    id: "history",
    path: () => CLIENTS,
    prepare: async (c) => {
      await openContract(c);
      await c.page
        .getByTestId("entity-history")
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
    markers: [{ n: 8, find: ({ page }) => page.getByTestId("entity-history") }],
  },
];
