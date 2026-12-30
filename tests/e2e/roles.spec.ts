import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { openSections } from "./support/permissions";

/**
 * ADR-045: the Global Admin creates a role with its names and permissions,
 * edits it, and can give it to a user. Needs the auth environment (E2E_AUTH=1).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("the Global Admin creates and edits a custom role, then offers it to users", async ({
  page,
}) => {
  const stamp = Date.now();
  const email = `roles-${stamp}@lift.local`;
  const name = `Dispatcher ${stamp}`;
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Global ${stamp}`));
  await signIn(page, email);

  // Sections other than the current page's start folded for a Global Admin.
  await page.getByRole("button", { name: "Administration", exact: true }).click();
  // One menu link for Users & Roles; the Roles tab sits above the Users page (ADR-067).
  await page.getByRole("link", { name: "Users & Roles" }).click();
  await page
    .getByRole("navigation", { name: "Pages of this section" })
    .getByRole("link", { name: "Roles", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Roles", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Global Admin", exact: true }).click();
  await expect(page.getByText("always has every permission").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0);

  await page.goto("/en/admin/roles/new");
  await page.getByRole("button", { name: "Create role" }).click();
  await expect(page.getByText("Required").first()).toBeVisible();
  await page.getByLabel("Name in Romanian").fill(`Dispecer ${stamp}`);
  await page.getByLabel("Name in Russian").fill(`Диспетчер ${stamp}`);
  await page.getByLabel("Name in English").fill(name);
  await page.getByRole("combobox", { name: /sign in/ }).click();
  await page.getByRole("option", { name: /Field staff/ }).click();
  await openSections(page, "register", "servicing");
  await page.getByRole("checkbox", { name: "View servicing" }).click();
  await page.getByRole("checkbox", { name: "Write the service log" }).click();
  await expect(page.getByRole("checkbox", { name: "View the register" })).toBeDisabled();
  await page.getByRole("button", { name: "Create role" }).click();
  await expect(page.getByText("Role created.")).toBeVisible();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  await openSections(page, "servicing");
  await page.getByRole("checkbox", { name: "Write the service log" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Role saved.")).toBeVisible();
  await page.reload();
  const roleUrl = page.url();
  await openSections(page, "servicing");
  await expect(page.getByRole("checkbox", { name: "Write the service log" })).not.toBeChecked();
  await expect(page.getByRole("checkbox", { name: "View servicing" })).toBeChecked();

  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((t) => localStorage.setItem("ui-theme", t), theme);
    for (const url of ["/en/admin/roles", roleUrl, "/en/admin/roles/new"]) {
      await page.goto(url);
      await axe(page);
    }
  }

  await page.goto("/en/admin/users");
  await page.getByRole("button", { name: "New user" }).click();
  await page
    .getByRole("dialog", { name: "New user" })
    .getByRole("combobox", { name: "Role" })
    .click();
  await expect(page.getByRole("option", { name })).toBeVisible();
});
