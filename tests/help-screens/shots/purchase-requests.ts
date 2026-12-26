import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Procurement > Purchase Requests: the list (Ordered tab, so suppliers and
 * the partly received request show), one request, and the New Request form.
 */

const ORDERED = "/procurement/requests?tab=ordered";

/** A Card by its title. */
const card = ({ page }: ShotContext, title: string) =>
  page.locator('section[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });

export const purchaseRequestsShots: readonly ShotDefinition[] = [
  {
    article: "purchase-requests",
    id: "list",
    path: () => ORDERED,
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("procurement.requests.new"), exact: true }),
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
    article: "purchase-requests",
    id: "request",
    path: () => ORDERED,
    prepare: async (c) => {
      await c.page.locator("a[data-row-link]:visible").first().click();
      await card(c, c.label("procurement.request.details")).waitFor();
    },
    markers: [
      {
        n: 4,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("procurement.request.receive"), exact: true }),
      },
      { n: 5, find: (c) => card(c, c.label("procurement.request.details")) },
      {
        n: 6,
        find: (c) =>
          c.page.getByRole("region", { name: c.label("procurement.request.lines"), exact: true }),
      },
    ],
  },
  {
    article: "purchase-requests",
    id: "new",
    path: () => "/procurement/requests",
    prepare: async (c) => {
      await c.page
        .getByRole("button", { name: c.label("procurement.requests.new"), exact: true })
        .click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 7, find: ({ page }) => page.getByRole("dialog") }],
  },
  {
    article: "purchase-requests",
    id: "quotes",
    path: () => "/procurement/requests?tab=new",
    // The demo's new request for landing doors has two quotes (scripts/seed/demo-projects.ts).
    prepare: async (c) => {
      await c.page
        .locator("tr:visible, li:visible", { hasText: "Landing door" })
        .locator("a[data-row-link]:visible")
        .first()
        .click();
      const quotes = card(c, c.label("procurement.quotes.title"));
      await quotes.waitFor();
      await quotes.scrollIntoViewIfNeeded();
    },
    markers: [{ n: 8, find: (c) => card(c, c.label("procurement.quotes.title")) }],
  },
  {
    article: "purchase-requests",
    id: "safety",
    path: () => "/procurement/requests?tab=new",
    // The demo's request with a governor and a door lock (scripts/seed/demo-projects.ts).
    prepare: async (c) => {
      await c.page
        .locator("tr:visible, li:visible", { hasText: "Overspeed governor" })
        .locator("a[data-row-link]:visible")
        .first()
        .click();
      const safety = card(c, c.label("procurement.safety.title"));
      await safety.waitFor();
      await safety.scrollIntoViewIfNeeded();
    },
    markers: [{ n: 9, find: (c) => card(c, c.label("procurement.safety.title")) }],
  },
  {
    article: "purchase-requests",
    id: "search",
    path: () => "/procurement/requests?tab=new",
    // The demo's search for that door, made with the fakes (scripts/seed/demo-projects.ts).
    prepare: async (c) => {
      await c.page
        .locator("tr:visible, li:visible", { hasText: "Landing door 800" })
        .locator("a[data-row-link]:visible")
        .first()
        .click();
      await card(c, c.label("procurement.quotes.title"))
        .getByRole("button", { name: c.label("procurement.partSearch.view") })
        .click();
      await c.page.getByRole("dialog").getByRole("link").first().waitFor();
    },
    markers: [{ n: 10, find: ({ page }) => page.getByRole("dialog") }],
  },
  ...(
    [
      ["write", "supplierRequest", 11],
      ["answer", "supplierAnswer", 12],
    ] as const
  ).map(([id, texts, n]): ShotDefinition => ({
    article: "purchase-requests",
    id,
    path: () => "/procurement/requests?tab=new",
    // The demo's request for doors: its card has the buttons.
    prepare: async (c) => {
      await c.page
        .locator("tr:visible, li:visible", { hasText: "Landing door 800" })
        .locator("a[data-row-link]:visible")
        .first()
        .click();
      await card(c, c.label("procurement.quotes.title"))
        .getByRole("button", { name: c.label(`procurement.${texts}.title`), exact: true })
        .click();
      await c.page.getByRole("dialog").getByRole("textbox").waitFor();
    },
    markers: [{ n, find: ({ page }) => page.getByRole("dialog") }],
  })),
];
