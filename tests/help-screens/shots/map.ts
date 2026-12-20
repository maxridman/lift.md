import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Register > Map and the phone's "Lifts near me". Map tiles may not load in
 * the run, so the markers point at the controls, the legend and the cards.
 */
const MAP = "/register/map";

const aria = (c: ShotContext, key: string, tag = "*") =>
  c.page.locator(`main ${tag}[aria-label="${c.label(key)}"]`).first();
const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .first();
/** The "N buildings shown" card: the only card with building buttons. */
const listCard = ({ page }: ShotContext) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.locator("button[aria-pressed]") })
    .first();
/** The chosen building's card: it links to the client. */
const buildingCard = ({ page }: ShotContext) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.locator('a[href*="/register/clients/"]') })
    .first();
const mapRegion = (c: ShotContext) =>
  c.page.getByRole("region", { name: c.label("register.map.mapLabel"), exact: true }).first();

export const mapShots: readonly ShotDefinition[] = [
  {
    article: "map",
    id: "map",
    path: () => MAP,
    prepare: async (c) => {
      // Choose the first building of the list, then come back to the top.
      await listCard(c).locator("button[aria-pressed]").first().click();
      await buildingCard(c).waitFor();
      await c.page
        .locator("main h1")
        .first()
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
    markers: [
      { n: 1, find: (c) => aria(c, "register.map.search", "input") },
      { n: 2, find: (c) => aria(c, "register.map.stateFilter") },
      { n: 3, find: (c) => aria(c, "register.map.locality") },
      { n: 4, find: (c) => mapRegion(c) },
      { n: 5, find: (c) => card(c, c.label("register.map.legend")) },
      { n: 6, find: (c) => buildingCard(c) },
    ],
  },
  {
    article: "map",
    id: "list",
    path: () => MAP,
    prepare: async (c) => {
      await listCard(c).evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
    markers: [{ n: 7, find: (c) => listCard(c) }],
  },
  {
    article: "map",
    id: "nearby",
    path: () => "/m/map",
    markers: [
      { n: 8, find: (c) => mapRegion(c) },
      {
        n: 9,
        find: (c) =>
          c.page
            .getByRole("button", { name: c.label("field.nearby.findMe"), exact: true })
            .or(c.page.getByRole("button", { name: c.label("field.nearby.finding"), exact: true }))
            .first(),
      },
    ],
  },
];
