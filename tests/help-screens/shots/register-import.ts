import type { ShotContext, ShotDefinition } from "../shots";

/* Register > Import: the upload page, its recent imports, then the newest import (the demo seed's). */
const LIST = "/register/import";

const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .first();
const table = ({ page }: ShotContext) => page.locator('main [data-slot="data-table"]').first();
const pageHeader = ({ page }: ShotContext) =>
  page
    .locator("main header")
    .filter({ has: page.locator("h1") })
    .first();

export const registerImportShots: readonly ShotDefinition[] = [
  {
    article: "register-import",
    id: "upload",
    path: () => LIST,
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("link", { name: c.label("register.import.template") }),
      },
      { n: 2, find: (c) => card(c, c.label("register.import.uploadTitle")) },
      { n: 3, find: (c) => card(c, c.label("register.import.howTitle")) },
    ],
  },
  {
    article: "register-import",
    id: "recent",
    path: () => LIST,
    prepare: async (c) => {
      await c.page
        .getByRole("heading", { name: c.label("register.import.recent"), exact: true })
        .evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
    markers: [{ n: 4, find: (c) => table(c) }],
  },
  {
    article: "register-import",
    id: "detail",
    path: () => LIST,
    prepare: async (c) => {
      await c.page.locator("main a[data-row-link]:visible").first().click();
      await c.page
        .getByRole("button", { name: c.label("register.import.onlyErrors"), exact: true })
        .waitFor();
    },
    markers: [
      { n: 5, find: (c) => pageHeader(c) },
      {
        n: 6,
        find: (c) =>
          card(c, c.label("register.import.summaryDone")).or(
            card(c, c.label("register.import.summary")),
          ),
      },
      { n: 7, find: (c) => table(c) },
    ],
  },
];
