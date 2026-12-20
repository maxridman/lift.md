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

test("a company note under an article", async ({ page }) => {
  const admin = `help-note-${stamp}@lift.local`;
  await setPasswordFromLink(page, await freshFirstAdmin(admin, `Help Note ${stamp}`));
  await signIn(page, admin);

  const rule = `Call the office before 10:00 (${stamp}). Form: https://lift.md/`;
  await page.goto("/en/help/stops");
  await page.getByRole("button", { name: "Add Company Note" }).click();
  await page.getByLabel("Note in English").fill(rule);
  await page.getByRole("button", { name: "Save" }).click();
  const note = page.getByTestId("help-note").filter({ hasText: String(stamp) });
  await expect(note).toBeVisible();
  await expect(note.getByRole("link", { name: "https://lift.md/" })).toBeVisible();

  // The same note shows on the window's Help tab.
  await page.goto("/en/servicing/idle-periods?help=1");
  await expect(
    page.getByTestId("help-notes").getByText(String(stamp), { exact: false }),
  ).toBeVisible();
  const axe = await new AxeBuilder({ page })
    .include('[data-testid="help-notes"]')
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  // Archived, it leaves the article.
  await page
    .getByTestId("help-note")
    .filter({ hasText: String(stamp) })
    .getByRole("button", { name: "Archive" })
    .click();
  await page
    .getByRole("dialog", { name: "Archive this note?" })
    .getByRole("button", { name: "Archive" })
    .click();
  await expect(page.getByTestId("help-note").filter({ hasText: String(stamp) })).toHaveCount(0);
});
