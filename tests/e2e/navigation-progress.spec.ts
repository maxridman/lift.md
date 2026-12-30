import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const START = "/en/ui-preview/screens/clients";

/** Holds the server's answer for the elevators page until released. */
async function holdElevators(page: Page) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/screens\/elevators\?.*_rsc=/, async (route) => {
    await held;
    // The browser may have dropped the request by now.
    await route.continue().catch(() => undefined);
  });
  await page.goto(START);
  await expect(page.getByRole("heading", { level: 1, name: "Clients" })).toBeVisible();
  return () => release();
}

const bar = (page: Page) => page.locator('[data-slot="navigation-bar"]');
const card = (page: Page) => page.locator('[data-slot="navigation-window"]');

test.describe("a page that loads slowly (ADR-121)", () => {
  test("bar, then the window, then the page", async ({ page }) => {
    const release = await holdElevators(page);
    await page.getByRole("link", { name: "Elevators", exact: true }).click();
    await expect(bar(page)).toBeVisible();
    await expect(card(page)).toBeHidden();
    await expect(card(page)).toContainText("Opening “Elevators”");
    const { violations } = await new AxeBuilder({ page })
      .include('[data-slot="navigation-window"]')
      .analyze();
    expect(violations).toEqual([]);

    release();
    await expect(page.getByRole("heading", { level: 1, name: "Elevators" })).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);
  });

  test("Stay Here keeps the page, also when the answer comes later", async ({ page }) => {
    const release = await holdElevators(page);
    await page.getByRole("link", { name: "Elevators", exact: true }).click();
    await page.getByRole("button", { name: "Stay Here" }).click({ timeout: 15_000 });
    await expect(card(page)).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);

    release();
    await page.waitForTimeout(1_000);
    await expect(page).toHaveURL(new RegExp(`${START}$`));
    await expect(page.getByRole("heading", { level: 1, name: "Clients" })).toBeVisible();
    // The menu still works afterwards.
    await page.getByRole("link", { name: "Elevators", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Elevators" })).toBeVisible();
  });

  test("Try Again opens the page past the stuck request", async ({ page }) => {
    await holdElevators(page);
    await page.getByRole("link", { name: "Elevators", exact: true }).click();
    await page.getByRole("button", { name: "Try Again" }).click({ timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1, name: "Elevators" })).toBeVisible();
  });
});
