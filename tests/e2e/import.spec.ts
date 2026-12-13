import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { importWorkbook, registerFixture } from "../factories/register-import";
import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * Plan row 10 exit check in the browser, with the worker running: the
 * template downloads, a file with an error shows the error and can't be
 * imported, a clean file imports and its clients appear in the register,
 * and the import screens pass axe. Needs the auth environment and a worker
 * (E2E_AUTH=1; CI job "Auth e2e").
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database, the worker and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const email = `import-${stamp}@lift.local`;
const tag = `E2E${String(stamp).slice(-6)}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

async function upload(page: Page, name: string, bytes: Uint8Array) {
  await page.goto("/en/register/import");
  await page.locator('input[type="file"]').setInputFiles({
    name,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(bytes),
  });
  await page.getByRole("button", { name: "Upload and check" }).click();
  await expect(page).toHaveURL(/\/en\/register\/import\/[0-9a-f-]{36}$/);
}

test("an Excel file is checked, its errors shown, then imported", async ({ page }) => {
  // The first admin is a Global Admin, who holds every register permission.
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Import ${stamp}`));
  await signIn(page, email);

  // Sections other than the current page's start folded for a Global Admin.
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await page.getByRole("link", { name: "Import" }).first().click();
  await expect(page.getByRole("heading", { name: "Import from Excel", level: 1 })).toBeVisible();
  const template = await page.request.get("/api/v1/imports/register/template");
  expect(template.status()).toBe(200);
  expect(template.headers()["content-type"]).toContain("spreadsheetml");
  await axe(page);

  // A file with one bad IDNO: the error is named and the import is refused.
  const broken = registerFixture(`${tag}X`, 2, 1);
  broken.clients![0]!.idno = "123";
  await upload(page, "broken.xlsx", await importWorkbook(broken));
  await expect(page.getByText("Checked").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("IDNO has 13 digits").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Import into the register" })).toBeDisabled();

  // A clean file: confirm, the worker imports it, the clients are in the register.
  await upload(page, "clean.xlsx", await importWorkbook(registerFixture(tag, 2, 2)));
  await expect(page.getByText("No errors. You can import this file.")).toBeVisible({
    timeout: 20_000,
  });
  await axe(page);
  await page.getByRole("button", { name: "Import into the register" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Import" }).click();
  await expect(page.getByText(/^Imported on /)).toBeVisible({ timeout: 30_000 });

  await page.goto(`/en/register/clients?q=${encodeURIComponent(`Asociația ${tag}`)}`);
  await expect(page.getByText(`Asociația ${tag} 1`).first()).toBeVisible();
  await expect(page.getByText(`Asociația ${tag} 2`).first()).toBeVisible();
});
