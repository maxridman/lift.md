import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Sales > Offer Approvals: the demo offer waiting for a decision, then the
 * same offer opened on its opportunity's Offers tab with Approve and Return.
 */

const list = (c: ShotContext) =>
  c.page.locator(`main ul[aria-label="${c.label("sales.approvals.title")}"]`).first();
const firstOffer = (c: ShotContext) => list(c).locator("li").first();
const button = (c: ShotContext, key: string) =>
  c.page.getByRole("button", { name: c.label(key), exact: true });

export const salesApprovalsShots: readonly ShotDefinition[] = [
  {
    article: "sales-approvals",
    id: "list",
    path: () => "/sales/approvals",
    markers: [
      { n: 1, find: (c) => list(c) },
      { n: 2, find: (c) => firstOffer(c).locator("a").first() },
      { n: 3, find: (c) => firstOffer(c).locator("div > span").first() },
      { n: 4, find: (c) => firstOffer(c).locator("xpath=./*[2]") },
    ],
  },
  {
    article: "sales-approvals",
    id: "decision",
    path: () => "/sales/approvals",
    prepare: async (c) => {
      await firstOffer(c).locator("a").first().click();
      const approve = button(c, "sales.offers.approve");
      await approve.waitFor();
      await approve.evaluate((node) => {
        node.scrollIntoView({ block: "center" });
      });
    },
    markers: [
      { n: 5, find: (c) => button(c, "sales.offers.approve") },
      { n: 6, find: (c) => button(c, "sales.offers.return") },
    ],
  },
];
