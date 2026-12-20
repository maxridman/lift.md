import type { ShotContext, ShotDefinition } from "../shots";

/** Billing > Billing Months (src/modules/help/articles/billing-periods.ts). */
const PERIODS = "/billing/periods";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A card (section) by its heading. */
const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
    .first();

/** From the months list, the generated month (the demo seed generates last month's drafts). */
async function openMonth(c: ShotContext): Promise<void> {
  const { page, label } = c;
  await page
    .locator("tr, li")
    .filter({ has: page.locator("a[data-row-link]"), hasText: label("status.period.review") })
    .locator("a[data-row-link]")
    .locator("visible=true")
    .first()
    .click();
  await page.waitForURL(/\/billing\/periods\/\d{4}-\d{2}$/);
  await page.locator(`ul[aria-label="${label("billing.checklist.title")}"]`).waitFor();
}

/** The month's buttons: the generate button sits with the others in the header. */
const monthButtons = ({ page, label }: ShotContext) =>
  page
    .getByRole("button", {
      name: new RegExp(
        `^(${escape(label("billing.month.regenerate"))}|${escape(label("billing.month.generate"))})$`,
      ),
    })
    .locator("..");

export const billingPeriodsShots: readonly ShotDefinition[] = [
  {
    article: "billing-periods",
    id: "month",
    path: () => PERIODS,
    prepare: openMonth,
    markers: [
      { n: 1, find: (c) => monthButtons(c) },
      { n: 2, find: ({ page }) => page.locator('[data-slot="kpi-card"]').first().locator("..") },
      { n: 3, find: (c) => card(c, c.label("billing.checklist.title")) },
    ],
  },
  {
    article: "billing-periods",
    id: "review",
    path: () => PERIODS,
    prepare: async (c) => {
      await openMonth(c);
      // The invoices card in the middle: the statements above it, the sent mail below.
      await card(c, c.label("billing.invoices.title")).evaluate((el) =>
        el.scrollIntoView({ block: "center" }),
      );
    },
    markers: [
      { n: 4, find: ({ page }) => page.locator('[data-slot="data-table"]').first() },
      { n: 5, find: (c) => card(c, c.label("billing.invoices.title")) },
      { n: 6, find: (c) => card(c, c.label("billing.documentEmails.title")) },
    ],
  },
  {
    article: "billing-periods",
    id: "statement",
    path: () => PERIODS,
    prepare: async (c) => {
      await openMonth(c);
      await c.page
        .locator('[data-slot="data-table"]')
        .first()
        .locator("a[data-row-link]")
        .locator("visible=true")
        .first()
        .click();
      await c.page.waitForURL(/\/billing\/statements\//);
      await c.page
        .getByRole("heading", { name: c.label("billing.statement.summary"), exact: true })
        .waitFor();
    },
    markers: [
      {
        n: 7,
        find: ({ page, label }) =>
          page
            .getByRole("button", { name: label("billing.manual.add"), exact: true })
            .locator(".."),
      },
      { n: 8, find: (c) => card(c, c.label("billing.statement.summary")) },
      { n: 9, find: ({ page }) => page.locator('[data-slot="data-table"]').first() },
    ],
  },
];
