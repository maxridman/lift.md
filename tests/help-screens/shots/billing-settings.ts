import type { ShotContext, ShotDefinition } from "../shots";

/** Billing settings (src/modules/help/articles/billing-settings.ts). */
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const button = ({ page, label }: ShotContext, key: string) =>
  page
    .getByRole("button", { name: label(key), exact: true })
    .filter({ visible: true })
    .first();

const table = ({ page }: ShotContext) => page.locator('[data-slot="data-table"]').first();

export const billingSettingsShots: readonly ShotDefinition[] = [
  {
    article: "billing-settings",
    id: "company",
    path: () => "/billing/settings/company",
    markers: [
      {
        n: 1,
        // "Edit company details" once the details exist, "Add company details" before.
        find: ({ page, label }) =>
          page.getByRole("button", {
            name: new RegExp(
              `^(${escape(label("billing.company.edit"))}|${escape(label("billing.company.add"))})$`,
            ),
          }),
      },
      { n: 2, find: ({ page }) => page.locator('section[data-slot="card"]').first() },
    ],
  },
  {
    article: "billing-settings",
    id: "vat",
    path: () => "/billing/settings/vat",
    markers: [
      { n: 3, find: (c) => button(c, "billing.vat.new") },
      { n: 4, find: (c) => table(c) },
      {
        n: 5,
        find: (c) =>
          c.page.getByRole("columnheader", { name: c.label("billing.vat.until"), exact: true }),
      },
    ],
  },
  {
    article: "billing-settings",
    id: "types",
    path: () => "/billing/settings/receivable-types",
    markers: [
      { n: 6, find: (c) => button(c, "billing.typesSettings.add") },
      { n: 7, find: (c) => table(c) },
      { n: 8, find: (c) => button(c, "billing.typesSettings.edit") },
    ],
  },
];
