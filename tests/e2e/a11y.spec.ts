import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { asRole, SCREENS } from "./helpers";

for (const theme of ["light", "dark"] as const) {
  test.describe(`accessibility (${theme})`, () => {
    test.beforeEach(async ({ context }) => {
      await context.addInitScript((t) => localStorage.setItem("ui-theme", t), theme);
    });

    for (const path of SCREENS) {
      test(`${path} has no WCAG 2.2 AA violations`, async ({ page, context, baseURL }) => {
        await asRole(context, "accounting", baseURL!);
        await page.goto(`/ro${path}`);
        await page.waitForLoadState("networkidle");
        const result = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect(
          result.violations.map(
            (v) =>
              `${v.id}: ${v.nodes
                .map((n) => n.target.join(" "))
                .slice(0, 3)
                .join(" | ")}`,
          ),
        ).toEqual([]);
      });
    }
  });
}
