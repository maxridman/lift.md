import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Administration > Shared Inboxes. The run's fresh Global Admin finds no
 * connected inbox, so the card and Members markers fall back to the empty card.
 */
const CARD = 'main section[data-slot="card"]';

const members = (c: ShotContext) => {
  const name = c.label("mail.inboxes.members");
  return c.page
    .locator(`main section[aria-label="${name}"], ${CARD}:not(:has(section[aria-label="${name}"]))`)
    .first();
};

export const sharedInboxesShots: readonly ShotDefinition[] = [
  {
    article: "shared-inboxes",
    id: "inboxes",
    path: () => "/admin/mail",
    markers: [
      {
        n: 1,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("mail.inboxes.connectZoho"), exact: true }),
      },
      { n: 2, find: ({ page }) => page.locator(CARD).first() },
      { n: 3, find: members },
    ],
  },
];
