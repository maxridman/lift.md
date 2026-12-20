import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Procurement > Tenders: the Participating tab (the demo seed always joins
 * one tender; open suggestions depend on the fixtures' deadlines), then that
 * tender, top and Our Participation.
 */

const PARTICIPATING = "/procurement/tenders?tab=participating";

const pageHeader = ({ page }: ShotContext) =>
  page
    .locator("main header")
    .filter({ has: page.locator("h1") })
    .first();
const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .first();
const firstRow = ({ page }: ShotContext) => page.locator("main table tbody tr").first();

async function openFirstTender(c: ShotContext) {
  await c.page.locator("main a[data-row-link]:visible").first().click();
  await card(c, c.label("tenders.details")).waitFor();
}

export const tendersShots: readonly ShotDefinition[] = [
  {
    article: "tenders",
    id: "list",
    path: () => PARTICIPATING,
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("link", { name: c.label("tenders.settings.title"), exact: true }),
      },
      { n: 2, find: ({ page }) => page.locator('main [data-slot="tabs-list"]').first() },
      {
        n: 3,
        find: (c) => c.page.locator(`input[aria-label="${c.label("tenders.search")}"]`).first(),
      },
      { n: 4, find: (c) => firstRow(c) },
      { n: 5, find: (c) => firstRow(c).locator('a[target="_blank"]').first() },
    ],
  },
  {
    article: "tenders",
    id: "tender",
    path: () => PARTICIPATING,
    prepare: openFirstTender,
    markers: [
      { n: 6, find: (c) => pageHeader(c) },
      {
        n: 7,
        find: (c) =>
          c.page
            .getByRole("button", { name: c.label("tenders.fillIn"), exact: true })
            .locator(".."),
      },
      { n: 8, find: (c) => card(c, c.label("tenders.details")) },
    ],
  },
  {
    article: "tenders",
    id: "participation",
    path: () => PARTICIPATING,
    prepare: async (c) => {
      await openFirstTender(c);
      await card(c, c.label("tenders.participation")).evaluate((node) => {
        node.scrollIntoView({ block: "start" });
        window.scrollBy(0, -80);
      });
    },
    markers: [{ n: 9, find: (c) => card(c, c.label("tenders.participation")) }],
  },
];
