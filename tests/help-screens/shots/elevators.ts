import type { ShotDefinition, ShotContext } from "../shots";

/** Register > Elevators: the list, then one elevator under a maintenance contract (top, middle and bottom of its page). */
const LIST = "/register/elevators?agreement=maintenance";

const filterBar = ({ page }: ShotContext) => page.locator('main [data-slot="filter-bar"]').first();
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

/** Opens the first elevator of the list and waits for its page. */
async function openFirstElevator(c: ShotContext) {
  await c.page.locator("main a[data-row-link]:visible").first().click();
  await card(c, c.label("register.elevator.equipment")).waitFor();
}

export const elevatorsShots: readonly ShotDefinition[] = [
  {
    article: "elevators",
    id: "list",
    path: () => LIST,
    markers: [
      {
        n: 1,
        find: ({ page, label }) =>
          page.getByRole("button", { name: label("register.qr.bulkIssue") }).locator("xpath=.."),
      },
      {
        n: 2,
        find: (c) =>
          c.page.locator(`input[aria-label="${c.label("register.elevators.search")}"]`).first(),
      },
      {
        n: 3,
        find: (c) =>
          filterBar(c)
            .getByRole("button", { name: c.label("register.elevator.status"), exact: true })
            .locator("xpath=.."),
      },
      { n: 4, find: ({ page }) => page.locator("main table tbody tr").first() },
    ],
  },
  {
    article: "elevators",
    id: "elevator",
    path: () => LIST,
    prepare: openFirstElevator,
    markers: [
      { n: 5, find: (c) => pageHeader(c) },
      { n: 6, find: (c) => card(c, c.label("register.elevator.equipment")) },
      { n: 7, find: (c) => card(c, c.label("register.elevator.service")) },
    ],
  },
  {
    article: "elevators",
    id: "cards",
    path: () => LIST,
    prepare: async (c) => {
      await openFirstElevator(c);
      // Below the sticky top bar, so the card's title shows.
      await card(c, c.label("register.elevator.linkUps.title")).evaluate((el) =>
        window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 80),
      );
    },
    markers: [
      { n: 16, find: (c) => card(c, c.label("register.elevator.linkUps.title")) },
      { n: 8, find: (c) => card(c, c.label("register.elevator.photo.title")) },
      { n: 9, find: (c) => card(c, c.label("register.qr.title")) },
      { n: 10, find: (c) => card(c, c.label("register.map.location")) },
    ],
  },
  {
    article: "elevators",
    id: "work",
    path: () => LIST,
    prepare: async (c) => {
      await openFirstElevator(c);
      await card(c, c.label("servicing.assignees.title")).evaluate((el) =>
        el.scrollIntoView({ block: "start" }),
      );
    },
    markers: [
      { n: 11, find: (c) => card(c, c.label("servicing.assignees.title")) },
      { n: 12, find: ({ page }) => page.getByTestId("servicing-history") },
      { n: 13, find: (c) => card(c, c.label("procurement.materials.card")) },
      { n: 14, find: (c) => card(c, c.label("tasks.linkedTitle")) },
      { n: 15, find: ({ page }) => page.getByTestId("entity-history") },
    ],
  },
];
