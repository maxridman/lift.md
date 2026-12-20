import type { ShotContext, ShotDefinition } from "../shots";

/**
 * Billing > Payment Milestones (src/modules/help/articles/billing-milestones.ts).
 * The demo seed registers the won demo contract, so its signing milestone
 * waits on the Due tab with "Issue Statement".
 */
const MILESTONES = "/billing/milestones";

const header = ({ page, label }: ShotContext, key: string) =>
  page.getByRole("columnheader", { name: label(key), exact: true });

const issueButton = ({ page, label }: ShotContext) =>
  page
    .getByRole("button", { name: label("sales.milestonesPage.issue"), exact: true })
    .filter({ visible: true })
    .first();

export const billingMilestonesShots: readonly ShotDefinition[] = [
  {
    article: "billing-milestones",
    id: "list",
    path: () => MILESTONES,
    markers: [
      { n: 1, find: ({ page }) => page.getByRole("tablist").first() },
      { n: 2, find: ({ page }) => page.locator("table tbody tr").first() },
      { n: 3, find: (c) => header(c, "sales.milestonesPage.contract") },
      { n: 4, find: (c) => header(c, "sales.milestonesPage.when") },
      { n: 5, find: (c) => header(c, "sales.milestonesPage.status") },
      { n: 6, find: (c) => issueButton(c) },
    ],
  },
  {
    article: "billing-milestones",
    id: "issue",
    path: () => MILESTONES,
    prepare: async (c) => {
      await issueButton(c).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 7, find: ({ page }) => page.getByRole("dialog") }],
  },
];
