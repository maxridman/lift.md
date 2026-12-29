import type { ShotContext, ShotDefinition } from "../shots";

/**
 * Mail and Mail Accounts. The run signs in as a fresh Global Admin with no
 * connected mailbox, so /mail shows its empty state; the markers point at
 * parts that exist with and without mail.
 */
const card = (c: ShotContext, key: string) =>
  c.page
    .locator('section[data-slot="card"]')
    .filter({ has: c.page.getByRole("heading", { level: 2, name: c.label(key), exact: true }) })
    .first();

export const mailShots: readonly ShotDefinition[] = [
  {
    article: "mail",
    id: "inbox",
    path: () => "/mail",
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("link", { name: c.label("mail.inbox.accounts"), exact: true }).first(),
      },
      { n: 2, find: ({ page }) => page.locator('[data-slot="card"]').first() },
    ],
  },
  {
    article: "mail",
    id: "accounts",
    path: () => "/mail/accounts",
    markers: [
      { n: 3, find: (c) => card(c, "mail.accounts.myMailbox") },
      {
        n: 4,
        find: (c) =>
          c.page
            .getByRole("button", { name: c.label("mail.accounts.connectZoho"), exact: true })
            .or(c.page.getByRole("button", { name: c.label("mail.accounts.disconnect") }))
            .first(),
      },
      { n: 5, find: (c) => card(c, "mail.accounts.sharedTitle") },
    ],
  },
];
