import { readFileSync } from "node:fs";
import { join } from "node:path";

import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { ibanCheckDigits } from "../../src/platform/iban";
import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * M3 phase 4 exit check in the browser, with the worker running: an own
 * account is added, the anonymized FinComBank week is uploaded on the Russian
 * screens, checked (totals per day), imported, and the same file is refused
 * the second time. Needs the auth environment and a worker (E2E_AUTH=1).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database, the worker and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const email = `bank-${stamp}@lift.local`;
// A fresh own IBAN per run, so the statement is new each time.
const bban = `FT${String(stamp).padStart(18, "0").slice(-18)}`;
const iban = `MD${ibanCheckDigits("MD", bban)}${bban}`;
const fixture = readFileSync(
  join(process.cwd(), "tests/fixtures/bank/fincombank-week.xml"),
  "latin1",
);
const statement = fixture.replace(/IBAN_A="[A-Z0-9]+"/g, `IBAN_A="${iban}"`);

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

async function upload(page: Page) {
  await page.goto("/ru/bank/imports");
  await page.locator('input[type="file"]').setInputFiles({
    name: "extras.xml",
    mimeType: "application/xml",
    buffer: Buffer.from(statement, "latin1"),
  });
  await page.getByRole("button", { name: "Загрузить и Проверить" }).click();
}

test("a FinComBank statement is checked, imported once and refused the second time", async ({
  page,
}) => {
  // The first admin is a Global Admin, who holds every bank permission.
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Bank ${stamp}`));
  await signIn(page, email);

  await page.goto("/en/bank/settings/accounts");
  await page.getByRole("button", { name: "Add Account" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("textbox", { name: /IBAN/ }).fill(iban);
  await drawer.getByRole("textbox", { name: /^Name/ }).fill(`E2E ${stamp}`);
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`E2E ${stamp}`).first()).toBeVisible();

  await upload(page);
  await expect(page).toHaveURL(/\/ru\/bank\/imports\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { name: /^Выписка 07\.12\.2026/, level: 1 })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByText("Итоги по Дням")).toBeVisible();
  await axe(page);

  await page.getByRole("button", { name: "Импортировать Новые Строки" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Импортировать" }).click();
  await expect(page.getByText(/^Импортировано .*: 88 новых строк/)).toBeVisible({
    timeout: 30_000,
  });

  // The same bytes again: refused before anything is stored.
  await upload(page);
  await expect(page.getByText("Этот файл уже загружен.").first()).toBeVisible();

  await page.goto("/ru/bank/imports");
  await expect(page.getByRole("heading", { name: "Банковские Выписки", level: 1 })).toBeVisible();
  await expect(page.getByText(`E2E ${stamp}`).first()).toBeVisible();
  await axe(page);

  // The worker matched the new lines: nobody in this database pays, so credits wait unmatched.
  await page.goto("/ru/bank/transactions?tab=unmatched");
  await expect(page.getByRole("heading", { name: "На Проверку", level: 1 })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Не Сопоставлены/ })).toBeVisible();
  await axe(page);
  await page.getByRole("row").nth(1).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/ru\/bank\/transactions\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Назначить Категорию" }).click();
  const categorize = page.getByRole("dialog");
  await categorize.getByRole("combobox", { name: /Категория/ }).click();
  await page.getByRole("option", { name: "Прочие поступления" }).click();
  await categorize
    .getByRole("button", { name: /Сохранить|Назначить/ })
    .last()
    .click();
  await expect(page.getByText("Категория назначена.").first()).toBeVisible();
  await expect(page.getByText("Действует")).toBeVisible();
  await axe(page);

  // A wrong decision is reversed with a reason; the line is open again.
  await page.getByRole("button", { name: "Отменить" }).click();
  const reverse = page.getByRole("dialog");
  await reverse.getByRole("textbox").fill("Ошибочная категория");
  await reverse.getByRole("button", { name: "Отменить" }).click();
  await expect(page.getByText("Решение отменено.").first()).toBeVisible();
  await expect(page.getByText("Отменено", { exact: true })).toBeVisible();

  // Categories and remembered rules live under bank settings.
  await page.goto("/ru/bank/settings/categories");
  await expect(page.getByRole("heading", { name: "Категории и Правила", level: 1 })).toBeVisible();
  await expect(page.getByText("Прочие поступления").first()).toBeVisible();
  await axe(page);
});
