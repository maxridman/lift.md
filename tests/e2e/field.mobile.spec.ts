import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { asRole } from "./helpers";

test("field elevator view works on a phone in Russian", async ({ page, context, baseURL }) => {
  await asRole(context, "servicing", baseURL!);
  await page.goto("/ru/ui-preview/screens/field-elevator");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^[A-Z]{2}-\d{4}$/);
  const actions = page.getByRole("button", { name: "Записать выезд" });
  await expect(actions).toBeVisible();
  await expect(actions).toBeInViewport();
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => v.id)).toEqual([]);
});
