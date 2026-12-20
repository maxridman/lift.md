import type { ShotContext, ShotDefinition } from "../shots";

/** Billing > Receivables (src/modules/help/articles/receivables.ts). */
const RECEIVABLES = "/billing/receivables";

const openItemsHeading = ({ page, label }: ShotContext) =>
  page.getByRole("heading", { name: label("billing.receivables.openItems"), exact: true });

export const receivablesShots: readonly ShotDefinition[] = [
  {
    article: "receivables",
    id: "receivables",
    path: () => RECEIVABLES,
    markers: [
      {
        n: 1,
        find: ({ page, label }) =>
          page.getByRole("button", {
            name: label("notifications.clientSend.remindOverdue"),
            exact: true,
          }),
      },
      {
        n: 2,
        find: ({ page, label }) =>
          page.getByRole("link", { name: label("billing.receivables.export"), exact: true }),
      },
      {
        n: 3,
        find: ({ page, label }) =>
          page
            .locator('section[data-slot="card"]')
            .filter({ hasText: label("billing.receivables.totalOutstanding") })
            .first(),
      },
      { n: 4, find: ({ page }) => page.locator('[data-slot="data-table"]').first() },
    ],
  },
  {
    article: "receivables",
    id: "open-items",
    path: () => RECEIVABLES,
    prepare: async (c) => {
      await openItemsHeading(c).evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
    markers: [
      {
        n: 5,
        find: ({ page, label }) =>
          page.getByRole("button", { name: label("billing.receivables.add"), exact: true }),
      },
      // Open Items is the last table (Deferrals, when there are any, comes before it).
      { n: 6, find: ({ page }) => page.locator('[data-slot="data-table"]').last() },
    ],
  },
];
