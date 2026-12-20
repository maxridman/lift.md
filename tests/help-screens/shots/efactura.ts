import type { ShotContext, ShotDefinition } from "../shots";

/** Billing settings > e-Factura (src/modules/help/articles/efactura.ts). */
const SETTINGS = "/billing/settings/efactura";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** "Connect account" before the account is saved, "Edit" after. */
const openButton = ({ page, label }: ShotContext) =>
  page.getByRole("button", {
    name: new RegExp(
      `^(${escape(label("billing.efactura.add"))}|${escape(label("billing.efactura.edit"))})$`,
    ),
  });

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

export const efacturaShots: readonly ShotDefinition[] = [
  {
    article: "efactura",
    id: "settings",
    path: () => SETTINGS,
    markers: [
      { n: 1, find: (c) => openButton(c) },
      { n: 2, find: ({ page }) => page.locator('section[data-slot="card"]').first() },
    ],
  },
  {
    article: "efactura",
    id: "form",
    path: () => SETTINGS,
    prepare: async (c) => {
      await openButton(c).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [
      { n: 3, find: (c) => field(c, "billing.efactura.fields.username") },
      { n: 4, find: (c) => field(c, "billing.efactura.fields.password") },
      { n: 5, find: (c) => field(c, "billing.efactura.fields.endpoint") },
    ],
  },
];
