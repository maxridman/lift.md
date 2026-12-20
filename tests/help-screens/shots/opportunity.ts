import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Sales > one opportunity: the demo opportunity in Specification (it has a
 * client, an elevator specification and a file), and the demo offer waiting
 * for approval, opened from Offer Approvals on its Offers tab.
 */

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
/** The offer card: the one holding the offer's lines table. */
const offerCard = (c: ShotContext) =>
  c.page
    .locator('main section[data-slot="card"]')
    .filter({ has: c.page.locator(`table[aria-label="${c.label("sales.offers.lines")}"]`) })
    .first();

/** Scrolls an element to the top, clear of the sticky top bar. */
const toTop = async (el: ReturnType<typeof card>) => {
  await el.evaluate((node) => {
    node.scrollIntoView({ block: "start" });
    window.scrollBy(0, -80);
  });
};

/** The first opportunity in the Specification column of the board. */
async function openSpecification(c: ShotContext) {
  await c.page
    .getByTestId("kanban-column-specification")
    .getByTestId("kanban-card")
    .first()
    .locator('a[href*="/sales/opportunities/"]')
    .click();
  await card(c, c.label("sales.details")).waitFor();
}

export const opportunityShots: readonly ShotDefinition[] = [
  {
    article: "opportunity",
    id: "overview",
    path: () => "/sales",
    prepare: openSpecification,
    markers: [
      { n: 1, find: (c) => pageHeader(c) },
      {
        n: 2,
        find: (c) => c.page.getByRole("button", { name: c.label("sales.more"), exact: true }),
      },
      { n: 3, find: ({ page }) => page.locator('main [data-slot="tabs-list"]').first() },
      { n: 4, find: (c) => card(c, c.label("sales.details")) },
      { n: 5, find: (c) => card(c, c.label("sales.elevatorSpec.title")) },
    ],
  },
  {
    article: "opportunity",
    id: "files",
    path: () => "/sales",
    prepare: async (c) => {
      await openSpecification(c);
      await toTop(card(c, c.label("sales.files")));
    },
    markers: [{ n: 6, find: (c) => card(c, c.label("sales.files")) }],
  },
  {
    article: "opportunity",
    id: "offer",
    path: () => "/sales/approvals",
    prepare: async (c) => {
      await c.page
        .locator(`main ul[aria-label="${c.label("sales.approvals.title")}"] li a`)
        .first()
        .click();
      await c.page
        .getByRole("button", { name: c.label("sales.offers.approve"), exact: true })
        .waitFor();
      await toTop(offerCard(c));
    },
    markers: [
      { n: 7, find: (c) => offerCard(c) },
      {
        n: 8,
        find: (c) =>
          c.page
            .getByRole("button", { name: c.label("sales.offers.approve"), exact: true })
            .locator(".."),
      },
    ],
  },
];
