import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { importRegisterFile, sha256File } from "../../src/modules/companydir/service/sync";
import { systemActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { type AspRow, syntheticCompany, writeAspWorkbook } from "../factories/asp-register";
import { freshFirstAdmin, grantPermissions, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * Company directory, plan steps 6 and 7 (ADR-062): a client is created from
 * the state register, the duplicate IDNO is flagged, the client page shows
 * the register's view, a snapshot that liquidates the company shows it in
 * Register Changes, and the admin's import report runs an import on demand.
 * Company Search (Max 2026-12-13): a company is found, its details show the
 * founders, "Add as Client" creates the client, then it is "Already a Client".
 * Import progress and "Upload Register File" (Max 2026-12-13): a request
 * shows at once and the worker ends it; an uploaded file is imported with
 * the same checks. Synthetic register files only. Needs the auth environment
 * (E2E_AUTH=1) and a running worker.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const adminEmail = `companydir-${stamp}@lift.local`;
// One company per run, so a run never meets an earlier run's client.
const n = stamp % 9_000_000;
const ours = syntheticCompany(n);
const ourName = `TEST COMPANIA ${n}`;
const rows: AspRow[] = [ours, ...Array.from({ length: 40 }, (_, i) => syntheticCompany(i + 1))];
const dir = mkdtempSync(join(tmpdir(), "e2e-asp-"));

/**
 * The day after the newest applied snapshot, so retries, reruns and other
 * runs on the same database never meet an older-or-equal date (the import
 * refuses those as not_newer).
 */
async function nextSnapshotDate(): Promise<string> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    const { rows: latest } = await pool.query<{ d: string | null }>(
      "SELECT to_char(max(snapshot_date) + 1, 'DD.MM.YYYY') AS d FROM companydir.snapshot WHERE outcome = 'applied'",
    );
    return latest[0]?.d ?? "01.01.2027";
  } finally {
    await pool.end();
  }
}

async function importFile(file: readonly AspRow[]) {
  const date = await nextSnapshotDate();
  const path = join(dir, `${date}.xlsx`);
  await writeAspWorkbook(path, { rows: file, snapshotDate: date });
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  try {
    const worker = systemActor("worker:companydir", ["companydir.sync"], { requestId: newId() });
    const report = await importRegisterFile(
      drizzle(pool),
      worker,
      { path, sha256: sha256File(readFileSync(path)), source: null },
      { maxRowChangePct: 100 },
    );
    // The reason shows in the failure message when a file is refused.
    expect({ outcome: report.outcome, reason: report.rejectReason }).toEqual({
      outcome: "applied",
      reason: undefined,
    });
  } finally {
    await pool.end();
  }
}

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("a client is created from the state register and watched", async ({ page }) => {
  await importFile(rows);
  await setPasswordFromLink(page, await freshFirstAdmin(adminEmail, `Companydir ${stamp}`));
  await grantPermissions(adminEmail, ["companydir.watch"]);
  await signIn(page, adminEmail);

  await page.goto("/en/register/clients");
  await page.getByRole("button", { name: "Add Client" }).click();
  const dialog = page.getByRole("dialog", { name: "Add Client" });
  await dialog.getByRole("combobox", { name: "Find in the State Register" }).fill(ourName);
  await page.getByRole("option", { name: new RegExp(ourName) }).click();
  await expect(dialog.getByLabel("Legal name")).toHaveValue(
    `Societatea cu Răspundere Limitată "${ourName}"`,
  );
  await expect(dialog.getByLabel("IDNO")).toHaveValue(String(ours["IDNO/ Cod fiscal"]));
  await expect(dialog.getByLabel("Legal form")).toHaveValue("");
  await expect(dialog.getByLabel("Administrator")).toHaveValue(`POPESCU ION ${n}`);
  await axe(page);
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("heading", { level: 1 })).toContainText(ourName);
  const clientUrl = page.url();
  await expect(page.getByRole("heading", { name: "State Register" })).toBeVisible();
  await expect(page.getByText(`POPESCU ION ${n}`).first()).toBeVisible();
  await page.getByRole("tab", { name: /Contacts/ }).click();
  await expect(page.getByText("Administrator").first()).toBeVisible();
  await axe(page);

  // The same company again: the form points at the client we already have.
  await page.goto("/en/register/clients");
  await page.getByRole("button", { name: "Add Client" }).click();
  const again = page.getByRole("dialog", { name: "Add Client" });
  await again.getByRole("combobox", { name: "Find in the State Register" }).fill(ourName);
  await page.getByRole("option", { name: new RegExp(ourName) }).click();
  await expect(again.getByText("A client with this IDNO already exists")).toBeVisible();
  await expect(again.getByRole("link", { name: new RegExp(`Open .*${ourName}`) })).toHaveAttribute(
    "href",
    new RegExp(clientUrl.split("/").pop()!),
  );
  await page.keyboard.press("Escape");

  // The next register file liquidates the company: Register Changes lists our client.
  await importFile(rows.map((r) => (r === ours ? { ...r, "Data lichidării": "01.12.2026" } : r)));
  await page.goto("/en/register/changes");
  await expect(page.getByRole("heading", { name: "Register Changes", level: 1 })).toBeVisible();
  await page.getByPlaceholder("Search by client, company or IDNO").fill(ourName);
  await expect(page.getByRole("link", { name: new RegExp(ourName) }).first()).toBeVisible();
  await expect(page.getByText("Liquidated").first()).toBeVisible();
  await axe(page);

  // The import report, and a manual run.
  await page.goto("/en/admin/company-register");
  await expect(page.getByRole("heading", { name: "State Register", level: 1 })).toBeVisible();
  // The files above were imported directly, not as runs: wait for any earlier run to end.
  await expect(page.getByRole("button", { name: "Run Import Now" })).toBeEnabled({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Run Import Now" }).click();
  await expect(page.getByText("Import requested").first()).toBeVisible();
  // The request shows at once, with who asked; a second one waits for it.
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: /Import$/ }) });
  await expect(card.getByText(/Run by hand: requested by Companydir/)).toBeVisible();
  await axe(page);
  // The worker takes it and ends it (here ASP can't be reached, so it fails with a reason).
  await expect(card.getByRole("heading", { name: "Last Import" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "Run Import Now" })).toBeEnabled();
});

test("Company Search finds a company, shows its founders and adds it as a client", async ({
  page,
}) => {
  // A company of its own, so the first test's client doesn't claim it.
  const free = syntheticCompany(n + 1, {
    "Lista fondatorilor (cu indicarea cotei părţi în capitalul social %)": `POPESCU ION ${n} (60,00%), IONESCU ANA ${n} (40,00%)`,
  });
  const freeName = `TEST COMPANIA ${n + 1}`;
  const freeIdno = String(free["IDNO/ Cod fiscal"]);
  await importFile([...rows, free]);
  await signIn(page, adminEmail);

  await page.goto("/en/register/clients");
  await page.getByRole("link", { name: "Company Search" }).first().click();
  await expect(page.getByRole("heading", { name: "Company Search", level: 1 })).toBeVisible();
  await page.getByPlaceholder("Company name or IDNO").fill(freeIdno);
  const result = page.getByRole("link", { name: new RegExp(freeName) }).first();
  await expect(result).toBeVisible();
  await axe(page);
  await result.click();

  await expect(page.getByRole("heading", { level: 1 })).toContainText(freeName);
  await expect(page.getByText(`IONESCU ANA ${n}`)).toBeVisible();
  await expect(page.getByText(/40,00 %/)).toBeVisible();
  await expect(page.getByText(/Per the state register/).first()).toBeVisible();
  await axe(page);

  await page.getByRole("button", { name: "Add as Client" }).click();
  const dialog = page.getByRole("dialog", { name: "Add Client" });
  await expect(dialog.getByLabel("Legal name")).toHaveValue(
    `Societatea cu Răspundere Limitată "${freeName}"`,
  );
  await expect(dialog.getByLabel("IDNO")).toHaveValue(freeIdno);
  await expect(dialog.getByLabel("Administrator")).toHaveValue(`POPESCU ION ${n + 1}`);
  await dialog.getByRole("button", { name: "Save" }).click();
  // The company page has the same name: wait for the client page.
  await page.waitForURL(/\/register\/clients\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(freeName);
  const clientId = page.url().split("/").pop()!;

  // Back on the company: it is ours now, and the search says so too.
  await page.goto(`/en/register/companies/${freeIdno}`);
  await expect(page.getByText("Already a Client")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add as Client" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: new RegExp(`Open .*${freeName}`) })).toHaveAttribute(
    "href",
    new RegExp(clientId),
  );
  await page.goto(`/en/register/companies?q=${freeIdno}`);
  await expect(page.getByRole("link", { name: /Already a Client/ }).first()).toHaveAttribute(
    "href",
    new RegExp(clientId),
  );
  await axe(page);
});

test("an uploaded register file is imported, with its progress shown", async ({ page }) => {
  const path = join(dir, "upload.xlsx");
  await writeAspWorkbook(path, { rows, snapshotDate: await nextSnapshotDate() });
  await signIn(page, adminEmail);
  await page.goto("/en/admin/company-register");
  await expect(page.getByRole("button", { name: "Upload Register File" })).toBeEnabled({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "Upload Register File" }).click();
  const dialog = page.getByRole("dialog", { name: "Upload Register File" });
  await dialog.locator('input[type="file"]').first().setInputFiles(path);
  const start = dialog.getByRole("button", { name: "Start Import" });
  // Uploaded straight to the storage, then checked by the worker.
  await expect(start).toBeEnabled({ timeout: 60_000 });
  await axe(page);
  await start.click();
  await expect(page.getByText("File import requested").first()).toBeVisible();
  const card = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: /Import$/ }) });
  await expect(card.getByText(/Uploaded file: requested by Companydir/)).toBeVisible();
  await expect(card.getByText("Import finished.")).toBeVisible({ timeout: 90_000 });
  await expect(card.getByText(/companies: 0 new/)).toBeVisible();
  await expect(
    page.getByText("Uploaded file · Companydir", { exact: false }).first(),
  ).toBeVisible();
  await axe(page);
});
