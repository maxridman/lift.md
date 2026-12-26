import type { ShotDefinition } from "../shots";

/* Procurement > Savings: the demo's two orders of the same encoder (scripts/seed/demo-projects.ts). */
export const savingsShots: readonly ShotDefinition[] = [
  {
    article: "savings",
    id: "report",
    path: () => "/procurement/savings",
    markers: [1, 2, 3]
      .map(
        (n) =>
          ({
            n,
            find: ({ page }) => page.locator('[data-slot="kpi-card"]').nth(n - 1),
          }) satisfies ShotDefinition["markers"][number],
      )
      .concat([{ n: 4, find: ({ page }) => page.locator("main table tbody tr").first() }]),
  },
];
