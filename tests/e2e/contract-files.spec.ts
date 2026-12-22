import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedContractForFiles } from "./support/register-db";

/**
 * Contract files (ADR-101) in the browser: Register > Import > Contract files
 * matches dropped files by the contract number at the start of their names,
 * attaches only after confirm, and the contract's Documents card then lists
 * them with the signed copy marked and the orange notice gone. Needs the auth
 * environment and object storage (E2E_AUTH=1; CI job "Auth e2e").
 */
test.skip(
  !process.env.E2E_AUTH,
  "needs a migrated database, object storage and the auth environment",
);

const stamp = Date.now();
const email = `contract-files-${stamp}@lift.local`;
const tag = `E2E${String(stamp).slice(-6)}`;

// A minimal valid PDF and a real 1x1 PNG: uploads are checked by their magic bytes.
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/** The preview table (the phone list holds the same rows, hidden on a desktop). */
const preview = (page: Page) => page.getByRole("table", { name: "Contract files" });

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("a folder of contract files is previewed, attached and shown on the contract", async ({
  page,
}) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Contract files ${stamp}`));
  await signIn(page, email);
  const { contractId, number } = await seedContractForFiles(email, tag);
  const prefix = number.replace("/", "_");

  // Before: the contract has no file, so its Documents card warns in orange.
  await page.goto(`/en/register/contracts/${contractId}`);
  await expect(page.getByText("Contract file missing")).toBeVisible();

  await page.goto("/en/register/import/contract-files");
  await expect(page.getByRole("heading", { name: "Contract files", level: 1 })).toBeVisible();
  await axe(page);
  await page.getByTestId("contract-files-input").setInputFiles([
    { name: `${prefix} - contract semnat.pdf`, mimeType: "application/pdf", buffer: PDF },
    { name: `${prefix} - anexa.png`, mimeType: "image/png", buffer: PNG },
    { name: "NO-SUCH-999 - other.pdf", mimeType: "application/pdf", buffer: PDF },
  ]);

  // Nothing is attached before confirm; the unknown number is skipped.
  await expect(page.getByText("2 files for 1 contract; 1 skipped")).toBeVisible();
  await expect(preview(page).getByText("No such contract")).toBeVisible();
  await axe(page);
  await page.getByRole("button", { name: "Upload and attach 2 files" }).click();
  await expect(page.getByText("2 files attached")).toBeVisible({ timeout: 30_000 });

  // After: both files on the contract, the PDF marked as the signed copy, no warning.
  await page.goto(`/en/register/contracts/${contractId}`);
  await expect(page.getByText(`${prefix} - contract semnat.pdf`)).toBeVisible();
  await expect(page.getByText(`${prefix} - anexa.png`)).toBeVisible();
  await expect(page.getByText("Signed Copy", { exact: true })).toBeVisible();
  await expect(page.getByText("Contract file missing")).toHaveCount(0);

  // Dropping the same files again attaches nothing twice.
  await page.goto("/en/register/import/contract-files");
  await page
    .getByTestId("contract-files-input")
    .setInputFiles([
      { name: `${prefix} - contract semnat.pdf`, mimeType: "application/pdf", buffer: PDF },
    ]);
  await expect(preview(page).getByText("Already on the contract")).toBeVisible();
  await expect(page.getByRole("button", { name: /Upload and attach/ })).toHaveCount(0);
});
