import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Settings > SMS. The demo seed may have no sms.md account, so the button is
 * "Add account" or "Change account"; the second shot opens the form and
 * saves nothing.
 */
const PATH = "/admin/sms";

const accountButton = (c: ShotContext) =>
  c.page
    .getByRole("button", { name: c.label("smsSettings.add"), exact: true })
    .or(c.page.getByRole("button", { name: c.label("smsSettings.edit"), exact: true }))
    .first();

export const smsShots: readonly ShotDefinition[] = [
  {
    article: "sms",
    id: "account",
    path: () => PATH,
    markers: [
      { n: 1, find: accountButton },
      { n: 2, find: ({ page }) => page.locator('main section[data-slot="card"]').first() },
    ],
  },
  {
    article: "sms",
    id: "form",
    path: () => PATH,
    prepare: async (c) => {
      await accountButton(c).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 3, find: ({ page }) => page.getByRole("dialog") }],
  },
];
