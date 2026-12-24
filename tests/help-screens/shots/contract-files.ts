import type { ShotContext, ShotDefinition } from "../shots";

/* Contract files (ADR-101): the bulk tab, then the Documents card of a running maintenance contract. */
const BULK = "/register/import/contract-files";
const CLIENTS = "/register/clients?agreement=maintenance";

const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) })
    .first();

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
  const documents = card(c, label("register.contractFiles.title"));
  await documents.waitFor();
  await documents.evaluate((el) => el.scrollIntoView({ block: "center" }));
}

export const contractFilesShots: readonly ShotDefinition[] = [
  {
    article: "contract-files",
    id: "bulk",
    path: () => BULK,
    markers: [
      {
        n: 1,
        find: ({ page }) => page.locator('main section[data-slot="card"]').first(),
      },
    ],
  },
  {
    article: "contract-files",
    id: "card",
    path: () => CLIENTS,
    prepare: openContract,
    markers: [{ n: 2, find: (c) => card(c, c.label("register.contractFiles.title")) }],
  },
];
