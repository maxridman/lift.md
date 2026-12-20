import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * In-app Help (ADR-100, criterion 2): every window has a Help tab with its
 * article in the reader's language, the URL keeps it, and the help centre
 * finds an article by a word of its text.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `help-${stamp}@lift.local`;

test("Help tab and help centre", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Help ${stamp}`));
  await signIn(page, email);

  await page.goto("/ru/servicing/board");
  await page.getByRole("tab", { name: "Справка" }).click();
  await expect(page).toHaveURL(/[?&]help=1/);
  await expect(page.getByRole("heading", { name: "Панель Лифтов", level: 1 })).toBeVisible();
  await expect(page.getByText("Что есть на экране")).toBeVisible();

  // The URL keeps the tab: a shared link opens Help directly.
  await page.reload();
  await expect(page.getByTestId("help-article")).toBeVisible();
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  // Back to the window.
  await page.getByRole("tab", { name: "Панель Лифтов" }).click();
  await expect(page).not.toHaveURL(/help=1/);
  await expect(page.getByTestId("help-article")).toHaveCount(0);

  // Every window has its article now, the Administration ones too.
  await page.goto("/en/admin/users?help=1");
  await expect(page.getByTestId("help-article")).toBeVisible();
  await expect(page.getByText("The article for this window is being written")).toHaveCount(0);

  // The help centre finds the article by a word of its text.
  await page.goto("/ro/help?q=abonament");
  await page.getByRole("link", { name: "Panoul Ascensoarelor" }).click();
  await expect(page).toHaveURL(/\/ro\/help\/elevator-board$/);
  await expect(page.getByRole("heading", { name: "Panoul Ascensoarelor", level: 1 })).toBeVisible();
});
