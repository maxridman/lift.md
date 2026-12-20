import type { Locator } from "@playwright/test";

import type { ShotContext, ShotDefinition } from "../shots";

/** The review queue's default tab: the demo statement's known payers wait here as suggestions. */
const QUEUE = "/bank/transactions";

/** A card of the page, found by its own title. */
const card = ({ page }: ShotContext, title: string): Locator =>
  page
    .locator('section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .first();

export const bankShots: readonly ShotDefinition[] = [
  {
    article: "bank",
    id: "queue",
    path: () => QUEUE,
    markers: [
      { n: 1, find: ({ page }) => page.getByRole("tablist").first() },
      {
        n: 2,
        find: (c) =>
          c.page.getByRole("columnheader", { name: c.label("bank.queue.target"), exact: true }),
      },
      { n: 3, find: ({ page }) => page.locator("table tbody tr").first() },
    ],
  },
  {
    article: "bank",
    id: "line",
    path: () => QUEUE,
    prepare: async (c) => {
      await c.page.locator("a[data-row-link]").filter({ visible: true }).first().click();
      await c.page
        .getByRole("heading", { name: c.label("bank.queue.facts"), exact: true })
        .waitFor();
    },
    markers: [
      { n: 4, find: (c) => card(c, c.label("bank.queue.facts")) },
      { n: 5, find: (c) => card(c, c.label("bank.queue.suggestions")) },
      {
        n: 6,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("bank.queue.categorize"), exact: true }),
      },
      { n: 7, find: (c) => card(c, c.label("bank.queue.decisions")) },
    ],
  },
  {
    article: "bank",
    id: "imports",
    path: () => "/bank/imports",
    markers: [
      { n: 8, find: (c) => card(c, c.label("bank.imports.uploadTitle")) },
      { n: 9, find: ({ page }) => page.locator('[data-slot="data-table"]').first() },
    ],
  },
];
