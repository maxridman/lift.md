import type { ShotContext, ShotDefinition } from "../shots";

/**
 * Finance > Edit Statements and Servicing > Statement Edits (ADR-114). The demo
 * seed edits six of last month's drafts and sends four of them.
 */
const ACTS = "/billing/acts";
const APPROVALS = "/servicing/act-edits";

const grid = ({ page }: ShotContext) => page.locator("[data-act-grid]");
const act = (c: ShotContext) => grid(c).locator('[data-guide="act-edits.act"]').first();
const button = ({ page, label }: ShotContext, key: string) =>
  page.getByRole("button", { name: label(key), exact: true }).first();

/** The edited drafts, unfolded. */
async function openEdited(c: ShotContext): Promise<void> {
  await c.page.getByRole("tab", { name: c.label("billing.actEdits.filters.edited") }).click();
  await act(c).waitFor();
}

export const actEditsShots: readonly ShotDefinition[] = [
  {
    article: "act-edits",
    id: "grid",
    path: () => ACTS,
    markers: [
      {
        n: 1,
        find: ({ page }) => page.locator('[data-guide="act-edits.send"]').locator(".."),
      },
      { n: 2, find: ({ page }) => page.getByRole("tablist").last() },
      {
        n: 3,
        find: ({ page, label }) =>
          page.getByRole("searchbox", { name: label("billing.actEdits.search") }).locator("../.."),
      },
      { n: 4, find: (c) => act(c).locator("> div").first() },
    ],
  },
  {
    article: "act-edits",
    id: "elevators",
    path: () => ACTS,
    prepare: openEdited,
    markers: [
      { n: 5, find: (c) => act(c).locator("> div").nth(1) },
      { n: 6, find: (c) => act(c).locator("> div").last() },
    ],
  },
  {
    article: "act-approvals",
    id: "list",
    path: () => APPROVALS,
    markers: [
      { n: 1, find: ({ page }) => page.locator('[data-guide="act-approvals.approve-ticked"]') },
      {
        n: 2,
        find: ({ page, label }) =>
          page
            .getByRole("searchbox", { name: label("billing.actApprovals.search") })
            .locator("../.."),
      },
      { n: 3, find: ({ page }) => page.locator('section[data-slot="card"]').first() },
      { n: 4, find: (c) => button(c, "billing.actApprovals.return").locator("..") },
    ],
  },
];
