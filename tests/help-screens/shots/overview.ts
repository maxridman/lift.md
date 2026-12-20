import type { ShotContext, ShotDefinition } from "../shots";

/*
 * The management overview. The Global Admin holds every source permission,
 * so every card is there. On a 1440px desktop the cards stand two by two:
 * Debtors and Cash Forecast, then Accounting and Idle Days, then Projects by
 * Stage and Sales Pipeline, then What We Owe.
 */
const PATH = "/overview";

/** A Card by its title. */
const card = ({ page }: ShotContext, title: string) =>
  page.locator('section[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });

const toTop = async (c: ShotContext, title: string) => {
  await card(c, c.label(title)).evaluate((el) => el.scrollIntoView({ block: "start" }));
};

export const overviewShots: readonly ShotDefinition[] = [
  {
    article: "overview",
    id: "top",
    path: () => PATH,
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("button", { name: c.label("overview.refresh"), exact: true }),
      },
      {
        n: 2,
        find: (c) =>
          c.page
            .getByText(c.label("overview.asOf"))
            .or(c.page.getByText(c.label("overview.neverRefreshed")))
            .first(),
      },
      { n: 3, find: ({ page }) => page.getByTestId("news-card") },
      { n: 4, find: (c) => card(c, c.label("overview.problems.title")) },
    ],
  },
  {
    article: "overview",
    id: "money",
    path: () => PATH,
    // The key figures sit under the tall News card, so this shot starts at them.
    prepare: async ({ page }) => {
      await page
        .locator('[data-slot="kpi-card"]')
        .first()
        .evaluate((el) => {
          el.parentElement?.scrollIntoView({ block: "start" });
          // Clear the sticky top bar.
          window.scrollBy(0, -80);
        });
    },
    markers: [
      {
        n: 5,
        find: ({ page }) => page.locator('[data-slot="kpi-card"]').first().locator(".."),
      },
      { n: 6, find: (c) => card(c, c.label("overview.debtors.title")) },
      { n: 7, find: (c) => card(c, c.label("overview.forecast.title")) },
      { n: 8, find: (c) => card(c, c.label("overview.accounting.title")) },
      { n: 9, find: (c) => card(c, c.label("overview.idle.title")) },
    ],
  },
  {
    article: "overview",
    id: "more",
    path: () => PATH,
    prepare: (c) => toTop(c, "overview.projects.title"),
    markers: [
      { n: 10, find: (c) => card(c, c.label("overview.projects.title")) },
      { n: 11, find: (c) => card(c, c.label("overview.sales.title")) },
      { n: 12, find: (c) => card(c, c.label("overview.creditors.title")) },
    ],
  },
];
