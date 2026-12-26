import type { ShotContext, ShotDefinition } from "../shots";

/* Overview > Exchange Rates on the demo rates (scripts/seed/demo-currency.ts). */

const card = (c: ShotContext, key: string) =>
  c.page.locator('main section[data-slot="card"]').filter({
    has: c.page.getByRole("heading", { name: c.label(key), exact: true }),
  });
const bar = (c: ShotContext) => c.page.getByTestId("rates-open");

export const currencyShots: readonly ShotDefinition[] = [
  {
    article: "currency",
    id: "page",
    path: () => "/currency",
    markers: [
      { n: 1, find: bar },
      { n: 2, find: (c) => card(c, "currency.today") },
      { n: 3, find: (c) => card(c, "currency.calculator") },
      {
        n: 4,
        find: (c) => c.page.getByRole("button", { name: c.label("currency.setBank"), exact: true }),
      },
      { n: 5, find: (c) => card(c, "currency.history") },
    ],
  },
  {
    article: "currency",
    id: "bar",
    path: () => "/currency",
    prepare: async (c) => {
      await bar(c).click();
      await c.page.locator('[data-slot="popover-content"]').waitFor();
    },
    markers: [{ n: 1, find: bar }],
  },
];
