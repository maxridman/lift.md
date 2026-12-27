import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * Files with the folder tree (ADR-111), in Romanian: one row above the list
 * and no tabs, folders made, opened from the tree and found by name, and help
 * behind the `?` button. Rights and other people's My Files are covered by
 * integration `files.test.ts`.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `files-${stamp}@lift.local`;
const top = `Contracte ${stamp}`;
const inner = `Anexe ${stamp}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

async function newFolder(page: Page, name: string) {
  await page.getByRole("button", { name: "Dosar Nou" }).click();
  // Not by role alone: the toast that follows is a dialog too.
  const form = page.locator('[data-slot="drawer"]');
  await form.getByRole("textbox").fill(name);
  await form.getByRole("textbox").press("Enter");
  await expect(form).toBeHidden();
}

test("folders open from the tree, are found by name, and help sits behind a button", async ({
  page,
}) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Files ${stamp}`));
  await signIn(page, email);

  await page.goto("/ro/files/shared");
  await expect(page.getByRole("heading", { level: 1, name: "Fișiere Comune" })).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(0);
  await newFolder(page, top);

  const tree = page.getByRole("navigation", { name: "Dosare" });
  await tree.getByRole("link", { name: top }).click();
  await expect(page.getByRole("heading", { level: 1, name: top })).toBeVisible();
  await newFolder(page, inner);
  await expect(tree.getByRole("link", { name: inner })).toBeVisible();
  await axe(page);

  // From My Files the branch is closed: its arrow loads the folders.
  await tree.getByRole("link", { name: "Fișierele Mele" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Fișierele Mele" })).toBeVisible();
  await expect(tree.getByRole("link", { name: inner })).toHaveCount(0);
  await tree.getByRole("button", { name: `Dosarele din ${top}` }).click();
  await expect(tree.getByRole("link", { name: inner })).toBeVisible();

  const search = page.getByRole("searchbox", { name: "Căutați în fișiere" });
  await search.fill(inner.toLowerCase());
  await search.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: /^Căutare/ })).toBeVisible();
  const found = page.getByRole("list", { name: "Dosare și fișiere" });
  await expect(found.getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Pictograme" }).click();
  await axe(page);
  await found.getByRole("link", { name: inner }).click();
  await expect(page.getByRole("heading", { level: 1, name: inner })).toBeVisible();

  await page.getByRole("button", { name: "Ajutor" }).click();
  await expect(page).toHaveURL(/help=1/);
  await page.getByRole("button", { name: "Înapoi: Fișiere" }).click();
  await expect(page.getByRole("heading", { level: 1, name: inner })).toBeVisible();
});

test("a deleted folder comes back from the bin", async ({ page }) => {
  await signIn(page, email);
  await page.goto("/ro/files/my");
  const name = `Vechi ${stamp}`;
  await newFolder(page, name);
  await page.getByRole("button", { name: `Acțiuni pentru ${name}` }).click();
  await page.getByRole("menuitem", { name: "Șterge" }).click();
  await expect(page.getByText(/din Coș timp de 30 de zile/)).toBeVisible();
  await page.getByRole("button", { name: "Șterge", exact: true }).click();
  await expect(page.getByRole("link", { name })).toHaveCount(0);

  await page.getByRole("navigation", { name: "Dosare" }).getByRole("link", { name: "Coș" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Coș" })).toBeVisible();
  const bin = page.getByRole("list", { name: "Dosare și fișiere șterse" });
  await expect(bin.getByRole("listitem").filter({ hasText: name })).toContainText(
    "30 de zile rămase",
  );
  await axe(page);
  await bin.getByRole("button", { name: `Restabilește ${name}` }).click();
  await expect(bin.getByText(name)).toHaveCount(0);
  await page.goto("/ro/files/my");
  await expect(
    page.getByRole("list", { name: "Dosare și fișiere" }).getByRole("link", { name }),
  ).toBeVisible();
});

test("on a phone the tree opens in a drawer and closes on the chosen folder", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, email);
  await page.goto("/ro/files/my");
  await expect(page.getByRole("navigation", { name: "Dosare" })).toBeHidden();
  await page.getByRole("button", { name: "Dosare", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Dosare" });
  await axe(page);
  await drawer.getByRole("link", { name: top }).click();
  await expect(drawer).toBeHidden();
  await expect(page.getByRole("heading", { level: 1, name: top })).toBeVisible();
});
