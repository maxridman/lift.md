import { expect, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn, submitLogin } from "./support/auth-db";

/**
 * Plan row 7 exit check (ROADMAP M1: "theme, language, sidebar state, table
 * preferences and saved views are stored per user and follow the user to
 * another device"). Two browser contexts stand in for two devices.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `prefs-${stamp}@lift.local`;

test("preferences and saved views follow the user to a second browser", async ({ browser }) => {
  const first = await browser.newContext();
  const page = await first.newPage();
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Prefs ${stamp}`));
  await signIn(page, email);

  // Theme, sidebar and density through the shell.
  await page.getByRole("button", { name: /Prefs/ }).click();
  await page.getByRole("menuitem", { name: /^Theme/ }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  await page.getByRole("menuitem", { name: /^Table density/ }).click();
  await page.getByRole("menuitemradio", { name: "Compact" }).click();
  // Escape closes the submenu, then the menu.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);

  // Hide a column and save a view with a search.
  await page.goto("/en/admin/users");
  await page.getByRole("button", { name: "Columns" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Phone" }).click();
  await page.keyboard.press("Escape");
  await page.getByPlaceholder("Search name, email or phone").fill("prefs");
  await expect(page).toHaveURL(/q=prefs/);
  await page.getByTestId("saved-views").click();
  await page.getByRole("menuitem", { name: "Save current view…" }).click();
  const dialog = page.getByRole("dialog", { name: "Save view" });
  await dialog.getByLabel("Name").fill("Mine");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("View “Mine” saved")).toBeVisible();
  await expect(page.getByTestId("saved-views")).toHaveText(/Mine/);

  // Language last: the menu saves it, then the page switches to Russian.
  await page.getByRole("button", { name: /Prefs/ }).click();
  await page.getByRole("menuitem", { name: /^Language/ }).click();
  await page.getByRole("menuitemradio", { name: "Русский" }).click();
  await expect(page).toHaveURL(/\/ru\/admin\/users/);

  // A second browser with nothing stored locally.
  const second = await browser.newContext();
  const other = await second.newPage();
  await submitLogin(other, email);
  await expect(other).toHaveURL(/\/ru(\/overview)?$/);
  await expect(other.locator("html")).toHaveClass(/dark/);
  await expect(other.locator('[data-collapsed="true"]')).toBeVisible();
  await expect(other.locator('[data-density="compact"]')).toBeVisible();

  await other.goto("/en/admin/users");
  await expect(other.getByRole("columnheader", { name: "Email" })).toBeVisible();
  await expect(other.getByRole("columnheader", { name: "Phone" })).toHaveCount(0);
  await other.getByTestId("saved-views").click();
  await other.getByRole("menuitem", { name: "Mine" }).click();
  await expect(other).toHaveURL(/q=prefs/);
  await expect(other.getByTestId("saved-views")).toHaveText(/Mine/);

  // Delete it; the other user never saw it (views are per user: integration test).
  await other.getByTestId("saved-views").click();
  await other.getByRole("menuitem", { name: "Delete view “Mine”" }).click();
  await expect(other.getByText("View “Mine” deleted")).toBeVisible();

  await first.close();
  await second.close();
});
