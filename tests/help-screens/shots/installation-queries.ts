import type { ShotContext, ShotDefinition } from "../shots";

/** Installation Queries on the demo Telegram report (one installer report on a project). */
const PATH = "/projects/queries";

/** The first query card (a project report). */
const firstCard = ({ page }: ShotContext) => page.locator('li[data-testid="query-report"]').first();
const cardButton = (c: ShotContext, key: string) =>
  firstCard(c).getByRole("button", { name: c.label(key), exact: true });

export const installationQueriesShots: readonly ShotDefinition[] = [
  {
    article: "installation-queries",
    id: "overview",
    path: () => PATH,
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("heading", {
            level: 1,
            name: c.label("telegram.queries.installationTitle"),
          }),
      },
      {
        n: 2,
        find: (c) =>
          c.page
            .getByRole("heading", { name: c.label("telegram.queries.activity.title"), exact: true })
            .locator("xpath=ancestor::section[1]"),
      },
      { n: 3, find: (c) => c.page.getByRole("search") },
      {
        n: 4,
        find: (c) =>
          c.page
            .getByRole("tab", { name: c.label("telegram.queries.problemsTab"), exact: true })
            .locator("xpath=ancestor::*[@role='tablist'][1]"),
      },
      {
        n: 5,
        find: (c) => c.page.locator(`[aria-label="${c.label("telegram.queries.day")}"]`).first(),
      },
    ],
  },
  {
    article: "installation-queries",
    id: "card",
    path: () => PATH,
    prepare: async (c) => {
      await firstCard(c).evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
    markers: [
      { n: 6, find: (c) => firstCard(c) },
      { n: 7, find: (c) => firstCard(c).locator('[data-testid="query-suggestions"]') },
      { n: 8, find: (c) => cardButton(c, "telegram.queries.ask") },
      { n: 9, find: (c) => cardButton(c, "telegram.queries.resolve") },
    ],
  },
];
