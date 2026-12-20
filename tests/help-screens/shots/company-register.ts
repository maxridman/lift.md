import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Administration > State Register. A fresh demo database may have no import
 * runs: then the Current/Last Import card is missing and marker 3 falls back
 * to the hint under the buttons. The second shot opens the upload window and
 * starts nothing.
 */
const PATH = "/admin/company-register";

const button = (c: ShotContext, key: string) =>
  c.page.getByRole("button", { name: c.label(key), exact: true });

export const companyRegisterShots: readonly ShotDefinition[] = [
  {
    article: "company-register",
    id: "imports",
    path: () => PATH,
    markers: [
      { n: 1, find: (c) => button(c, "companydir.imports.upload") },
      { n: 2, find: (c) => button(c, "companydir.imports.runNow") },
      {
        n: 3,
        find: ({ page }) =>
          page.locator('main section[data-slot="card"], main [data-slot="alert"]').first(),
      },
      { n: 4, find: ({ page }) => page.locator('main [data-slot="data-table"]').first() },
    ],
  },
  {
    article: "company-register",
    id: "upload",
    path: () => PATH,
    prepare: async (c) => {
      await button(c, "companydir.imports.upload").click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 5, find: ({ page }) => page.getByRole("dialog") }],
  },
];
