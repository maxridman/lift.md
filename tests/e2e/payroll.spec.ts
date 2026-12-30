import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import ExcelJS from "exceljs";

import { freshFirstAdmin, linkFor, setPasswordFromLink, signIn, signOut } from "./support/auth-db";
import { openPermissions } from "./support/permissions";
import { nextPayrollMonth, seedCompletedInstallation } from "./support/payroll-db";

/**
 * M8 phase 7 exit check (Romanian payroll screens, ADR-061): payroll is an
 * explicit-only grant, so the Global Admin can't give it to themselves but
 * grants it to an accountant. The accountant sets the bonus rate, adds two
 * employees with salaries (one linked to their own login), calculates the
 * month, credits a completed installation, adds leave and a withholding,
 * approves, downloads the XLSX (cells checked) and marks the month paid.
 * Axe in light and dark, and on a phone-sized viewport. Needs the auth
 * environment (E2E_AUTH=1); the worker sends the accountant's invite
 * (MAILPIT_URL) or the spec opens it from the database.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const adminEmail = `payroll-admin-${stamp}@lift.local`;
const accountantEmail = `payroll-${stamp}@lift.local`;
const accountantName = `Contabil ${stamp}`;
const ion = `Ion Montator ${stamp}`;
const ana = `Ana Contabil ${stamp}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForFunction(() =>
      document
        .getAnimations()
        // The AI assistant button pulses without end (ADR-116).
        .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
    );
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      scheme,
    ).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

async function pick(page: Page, scope: Locator, label: RegExp, option: string) {
  await scope.getByRole("combobox", { name: label }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function grant(page: Page, label: string) {
  await page.getByRole("switch", { name: label, exact: true }).click();
  const dialog = page.getByRole("dialog", { name: new RegExp(`Grant “${label}”`) });
  await dialog.getByLabel("Reason").fill("Prepares and pays the salaries");
  await dialog.getByRole("button", { name: "Grant" }).click();
  return dialog;
}

const toast = (page: Page, text: string) =>
  expect(
    page
      .getByRole("region", { name: /Notific/ })
      .getByText(text)
      .first(),
  ).toBeVisible();

test("payroll is granted explicitly, prepared, approved, exported and paid", async ({ page }) => {
  test.setTimeout(180_000);

  // The Global Admin holds no payroll right and can't grant it to themselves.
  await setPasswordFromLink(page, await freshFirstAdmin(adminEmail, `Admin ${stamp}`));
  await signIn(page, adminEmail);
  expect((await page.goto("/ro/payroll"))?.status()).toBe(404);
  await page.goto("/en/admin/users");
  await page
    .getByRole("link", { name: `Admin ${stamp}` })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: `Admin ${stamp}`, level: 1 })).toBeVisible();
  // Their own payroll rows are listed as grant-only, with a switch they can't use.
  await openPermissions(page, "finance");
  await expect(page.getByRole("rowheader", { name: /View payroll/ })).toBeVisible();
  await expect(page.getByRole("switch", { name: "View payroll" })).toBeDisabled();

  // An accountant gets the three payroll rights from the admin.
  await page.goto("/en/admin/users");
  await page.getByRole("button", { name: "New user" }).click();
  const create = page.getByRole("dialog", { name: "New user" });
  await create.getByLabel("Name").fill(accountantName);
  await create.getByLabel("Work email").fill(accountantEmail);
  await pick(page, create, /^Role/, "Accounting");
  await create.getByRole("button", { name: "Create and send link" }).click();
  await expect(page.getByText("User created.")).toBeVisible();
  await expect(create).toBeHidden();
  // The list is paged: find the new user by search.
  await page.getByRole("searchbox", { name: "Search name, email or phone" }).fill(accountantEmail);
  await page.getByRole("link", { name: accountantName }).first().click();
  await expect(page.getByRole("heading", { name: accountantName, level: 1 })).toBeVisible();
  await openPermissions(page, "finance");
  for (const label of ["View payroll", "Prepare payroll", "Approve and pay payroll"]) {
    await grant(page, label);
    await expect(page.getByText("Permission updated").first()).toBeVisible();
  }
  for (const code of ["payroll.read", "payroll.write", "payroll.approve"]) {
    await expect(page.locator(`tr[data-permission="${code}"]`)).toHaveAttribute(
      "data-effective",
      "true",
    );
  }
  await signOut(page, /user menu/, "Sign out");
  await expect(page).toHaveURL(/\/en\/login/);

  const month = await nextPayrollMonth(adminEmail);
  await setPasswordFromLink(page, await linkFor(accountantEmail));
  await signIn(page, accountantEmail);
  // The installation task belongs to the accountant, so linking the login suggests them.
  const { number } = await seedCompletedInstallation(
    adminEmail,
    accountantEmail,
    String(stamp),
    month,
  );
  const [y, m] = month.split("-");
  const firstDay = `01.${m}.${y}`;

  // The bonus rate.
  await page.goto("/ro/payroll/settings");
  // The menu's one "Setări" link stands for every settings page (ADR-067 amended 2026-12-19).
  await expect(page.getByRole("link", { name: "Setări", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByRole("heading", { level: 1, name: "Bonus pe Montare" })).toBeVisible();
  await page.getByRole("button", { name: "Stabilește Bonusul" }).click();
  const rate = page.getByRole("dialog", { name: "Stabilește Bonusul" });
  await rate.getByRole("textbox", { name: /^Suma pe montare/ }).fill("500");
  await rate.getByLabel(/^Începe la/).fill(firstDay);
  await rate.getByLabel(/^Începe la/).press("Tab");
  await rate.getByRole("button", { name: "Salvează" }).click();
  await toast(page, "Bonusul este salvat");
  await axe(page);

  // Two employees with salaries; Ion is linked to the accountant's login.
  await page.goto("/ro/payroll/employees");
  for (const [name, iban, login] of [
    [ion, "MD24 AG00 0225 1000 1310 4168", accountantName],
    [ana, "MD11AG000000000000000222", null],
  ] as const) {
    await page.getByRole("button", { name: "Adaugă Angajat" }).click();
    const drawer = page.getByRole("dialog", { name: "Adaugă Angajat" });
    await drawer.getByRole("textbox", { name: /^Nume/ }).fill(name);
    await drawer.getByRole("textbox", { name: /^Funcție/ }).fill("Montator");
    await drawer.getByRole("textbox", { name: /^IBAN/ }).fill(iban);
    if (login) await pick(page, drawer, /^Cont/, login);
    await drawer.getByLabel(/^Angajat de la/).fill("01.01.2025");
    await drawer.getByLabel(/^Angajat de la/).press("Tab");
    await drawer.getByRole("button", { name: "Salvează" }).click();
    await toast(page, "Angajatul este adăugat");
    await expect(drawer).toBeHidden();
  }
  for (const [name, salary] of [
    [ion, "15000"],
    [ana, "10000"],
  ] as const) {
    await page
      .getByRole("button", { name: `Stabilește salariul pentru ${name}` })
      .first()
      .click();
    const drawer = page.getByRole("dialog", { name: `Salariul pentru ${name}` });
    await drawer.getByRole("textbox", { name: /^Brut lunar/ }).fill(salary);
    await drawer.getByLabel(/^De la/).fill(firstDay);
    await drawer.getByLabel(/^De la/).press("Tab");
    await drawer.getByRole("button", { name: "Salvează" }).click();
    await toast(page, "Salariul este salvat");
    await expect(drawer).toBeHidden();
  }
  await expect(page.getByText("MD24 AG00 0225 1000 1310 4168").first()).toBeVisible();
  await axe(page);

  // Open the month from the list and calculate it.
  await page.goto("/ro/payroll");
  await page.getByLabel(/^Luna/).fill(month);
  await page.getByRole("button", { name: "Deschide Luna" }).click();
  await expect(page).toHaveURL(new RegExp(`/ro/payroll/${month}$`));
  await expect(page.getByText("Încă necalculată")).toBeVisible();
  await page.getByRole("button", { name: "Calculează" }).click();
  await toast(page, "Luna este calculată");

  // Credit the installation to the suggested installer, then recalculate.
  await page
    .getByRole("button", { name: `Creditează ${ion} pentru ${number}` })
    .first()
    .click();
  await toast(page, `${ion} creditat`);
  await expect(page.getByText("Datele s-au schimbat de la ultimul calcul")).toBeVisible();
  await page.getByRole("button", { name: "Recalculează" }).click();
  await toast(page, "Luna este calculată");
  await expect(page.getByText("Datele s-au schimbat de la ultimul calcul")).toBeHidden();

  // Leave and a withholding for Ion.
  for (const line of [
    { kind: "Indemnizație de concediu", amount: "1000", days: "2" },
    { kind: "Reținere", amount: "1200", subkind: "Impozit pe venit" },
  ]) {
    await page.getByRole("button", { name: "Adaugă Rând" }).click();
    const drawer = page.getByRole("dialog", { name: "Adaugă Rând" });
    await pick(page, drawer, /^Angajat/, ion);
    await pick(page, drawer, /^Tip/, line.kind);
    if (line.subkind) await pick(page, drawer, /^Reținere/, line.subkind);
    await drawer.getByRole("textbox", { name: /^Suma/ }).fill(line.amount);
    if (line.days) await drawer.getByLabel(/^Zile de concediu/).fill(line.days);
    await drawer.getByRole("button", { name: "Salvează" }).click();
    await toast(page, "Rândul este adăugat");
    await expect(drawer).toBeHidden();
  }
  await expect(page.getByText("Reținere: Impozit pe venit").first()).toBeVisible();
  await axe(page);

  // Approve; the month freezes.
  await page.getByRole("button", { name: "Aprobă" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Aprobă" }).click();
  await toast(page, "Salariile sunt aprobate");
  await expect(page.getByText("Aprobată", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Adaugă Rând" })).toHaveCount(0);

  // The export: sheet one for 1C, sheet two for the bank.
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Descarcă XLSX" }).click();
  const file = await (await download).createReadStream();
  const book = new ExcelJS.Workbook();
  await book.xlsx.read(file);
  const salaries = book.getWorksheet("Salarii")!;
  expect(salaries.getRow(1).getCell(13).value).toBe("Net");
  const ionRow = salaries.getSheetValues().find((r) => Array.isArray(r) && r[1] === ion) as
    ExcelJS.CellValue[] | undefined;
  // Base 15 000 + bonus 500 + leave 1 000 = 16 500 gross; 1 200 income tax; 15 300 net.
  expect(ionRow?.slice(1, 14)).toEqual([
    ion,
    "MD24AG000225100013104168",
    15000,
    500,
    1000,
    0,
    0,
    16500,
    1200,
    0,
    0,
    0,
    15300,
  ]);
  const bank = book.getWorksheet("Banca")!;
  const anaRow = bank.getSheetValues().find((r) => Array.isArray(r) && r[1] === ana) as
    ExcelJS.CellValue[] | undefined;
  expect(anaRow?.slice(1, 4)).toEqual([ana, "MD11AG000000000000000222", 10000]);

  // Paid.
  await page.getByRole("button", { name: "Marchează Plătită" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Marchează Plătită" }).click();
  await toast(page, "Luna este marcată plătită");
  await expect(page.getByRole("button", { name: "Redeschide" })).toHaveCount(0);
  await axe(page);

  // The list, on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ro/payroll");
  await expect(page.getByRole("heading", { level: 1, name: "Luni de Salarizare" })).toBeVisible();
  await expect(page.locator('[data-status="paid"]:visible').first()).toBeVisible();
  await axe(page);
});
