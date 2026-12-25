import type { ShotDefinition } from "../shots";

/** Administration > Email Signatures: the company card first, then the addresses. */
const CARD = 'main section[data-slot="card"]';

export const emailSignaturesShots: readonly ShotDefinition[] = [
  {
    article: "email-signatures",
    id: "signatures",
    path: () => "/admin/mail/signatures",
    markers: [
      { n: 1, find: ({ page }) => page.locator(CARD).first() },
      { n: 2, find: ({ page }) => page.locator(CARD).nth(1) },
    ],
  },
];
