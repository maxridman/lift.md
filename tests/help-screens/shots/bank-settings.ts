import type { Locator } from "@playwright/test";

import type { ShotContext, ShotDefinition } from "../shots";

/** Bank settings (src/modules/help/articles/bank-settings.ts). */
const ACCOUNTS = "/bank/settings/accounts";

/** A card of the page, found by its own title. */
const card = ({ page }: ShotContext, title: string): Locator =>
  page
    .locator('section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .first();

const addButton = ({ page, label }: ShotContext) =>
  page.getByRole("button", { name: label("bank.accounts.new"), exact: true });

export const bankSettingsShots: readonly ShotDefinition[] = [
  {
    article: "bank-settings",
    id: "accounts",
    path: () => ACCOUNTS,
    markers: [
      { n: 1, find: (c) => addButton(c) },
      { n: 2, find: ({ page }) => page.locator('[data-slot="data-table"]').first() },
      {
        n: 3,
        find: (c) =>
          c.page
            .getByRole("button", { name: c.label("bank.accounts.archive"), exact: true })
            .filter({ visible: true })
            .first(),
      },
    ],
  },
  {
    article: "bank-settings",
    id: "new-account",
    path: () => ACCOUNTS,
    prepare: async (c) => {
      await addButton(c).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 4, find: ({ page }) => page.getByRole("dialog") }],
  },
  {
    article: "bank-settings",
    id: "categories",
    path: () => "/bank/settings/categories",
    markers: [
      { n: 5, find: (c) => card(c, c.label("bank.categories.rulesTitle")) },
      { n: 6, find: (c) => card(c, c.label("bank.categories.categoriesTitle")) },
    ],
  },
];
