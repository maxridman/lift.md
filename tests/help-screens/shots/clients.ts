import type { ShotDefinition, ShotContext } from "../shots";

/** Register > Clients: the list, then the first client's page (top, then the cards below). */
const LIST = "/register/clients";

const searchBox = (c: ShotContext) =>
  c.page.locator(`input[aria-label="${c.label("register.clients.search")}"]`).first();
const filterBar = ({ page }: ShotContext) => page.locator('main [data-slot="filter-bar"]').first();
const tabStrip = ({ page }: ShotContext) => page.locator('main [data-slot="tabs-list"]').first();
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

/** Opens the first client of the list and waits for its page. */
async function openFirstClient(c: ShotContext) {
  await c.page.locator("main a[data-row-link]:visible").first().click();
  await card(c, c.label("register.client.details")).waitFor();
}

export const clientsShots: readonly ShotDefinition[] = [
  {
    article: "clients",
    id: "list",
    path: () => LIST,
    markers: [
      { n: 1, find: (c) => tabStrip(c) },
      { n: 2, find: (c) => searchBox(c) },
      {
        n: 3,
        find: (c) =>
          filterBar(c).getByRole("button", { name: c.label("register.client.state"), exact: true }),
      },
      {
        n: 4,
        find: ({ page, label }) =>
          page.getByRole("button", { name: label("register.clients.new") }),
      },
      { n: 5, find: ({ page }) => page.locator("main table tbody tr").first() },
    ],
  },
  {
    article: "clients",
    id: "client",
    path: () => LIST,
    prepare: openFirstClient,
    markers: [
      { n: 6, find: (c) => pageHeader(c) },
      { n: 7, find: (c) => tabStrip(c) },
      { n: 8, find: (c) => card(c, c.label("register.client.buildings")) },
      { n: 9, find: (c) => card(c, c.label("register.client.details")) },
    ],
  },
  {
    article: "clients",
    id: "client-more",
    path: () => LIST,
    prepare: async (c) => {
      await openFirstClient(c);
      await card(c, c.label("register.stateRegister.title")).evaluate((el) =>
        el.scrollIntoView({ block: "start" }),
      );
    },
    markers: [
      { n: 10, find: (c) => card(c, c.label("register.stateRegister.title")) },
      { n: 11, find: (c) => card(c, c.label("mail.clientCard.title")) },
      { n: 12, find: ({ page }) => page.getByTestId("entity-history") },
    ],
  },
];
