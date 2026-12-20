import type { ShotContext, ShotDefinition } from "../shots";

/** Billing > Payments (src/modules/help/articles/payments.ts). */
const PAYMENTS = "/billing/payments";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const recordButton = ({ page, label }: ShotContext) =>
  page.getByRole("button", { name: label("billing.payments.record"), exact: true });

/** A field of the open form, by the start of its label (a required one ends in "*"). */
const field = ({ page, label }: ShotContext, key: string) =>
  page
    .getByRole("dialog")
    .locator('[data-slot="field"]')
    .filter({
      has: page
        .locator('[data-slot="label"]')
        .filter({ hasText: new RegExp(`^${escape(label(key))}`) }),
    })
    .first();

export const paymentsShots: readonly ShotDefinition[] = [
  {
    article: "payments",
    id: "list",
    path: () => PAYMENTS,
    markers: [
      { n: 1, find: (c) => recordButton(c) },
      { n: 2, find: ({ page }) => page.locator('[data-slot="data-table"]').first() },
    ],
  },
  {
    article: "payments",
    id: "record",
    path: () => PAYMENTS,
    prepare: async (c) => {
      await recordButton(c).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [
      { n: 3, find: (c) => field(c, "billing.payments.client") },
      { n: 4, find: (c) => field(c, "billing.payments.amount") },
      { n: 5, find: (c) => field(c, "billing.payments.against") },
      { n: 6, find: (c) => field(c, "billing.payments.allocate") },
    ],
  },
];
