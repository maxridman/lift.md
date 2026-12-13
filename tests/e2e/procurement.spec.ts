import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedFieldReports, seedServicedElevator } from "./support/register-db";

/**
 * M4 phase 7 exit check, in Russian: the Head of Servicing approves a part
 * with "order through procurement"; the worker turns it into a purchase
 * request, which procurement orders from a supplier and receives; the
 * elevator page shows the request as received. Needs the auth environment
 * (E2E_AUTH=1) and the worker running.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `procurement-${stamp}@lift.local`;
const supplier = `Lift Parts ${stamp}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("an approved part is ordered and received through procurement", async ({ page }) => {
  // The first admin is a Global Admin: approves parts and runs procurement.
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Снабжение ${stamp}`));
  const { elevatorId, internalCode } = await seedServicedElevator(
    email,
    `PR${String(stamp).slice(-6)}`,
  );
  await seedFieldReports(email, elevatorId);
  await signIn(page, email, "ru", {
    identifier: "Почта или номер телефона",
    password: "Пароль",
    submit: "Войти",
  });

  // A supplier to order from.
  await page.goto("/ru/procurement/suppliers");
  await expect(page.getByRole("heading", { level: 1, name: "Поставщики" })).toBeVisible();
  await page.getByRole("button", { name: "Новый Поставщик" }).click();
  const newSupplier = page.getByRole("dialog");
  await newSupplier.getByRole("textbox", { name: /^Название/ }).fill(supplier);
  await newSupplier.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Поставщик добавлен.").first()).toBeVisible();
  await axe(page);

  // Approve the part with the switch on (it is on by default).
  await page.goto("/ru/servicing/parts");
  const part = page.getByTestId("queue-row").filter({ hasText: internalCode });
  await part.getByRole("button", { name: "Одобрить" }).click();
  const approve = page.getByRole("dialog");
  await expect(approve.getByRole("checkbox", { name: "Заказать Через Снабжение" })).toBeChecked();
  await approve.getByRole("textbox", { name: /Цена за единицу/ }).fill("350,00");
  await approve.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Запчасть одобрена").first()).toBeVisible();

  // The worker makes the request; the elevator page shows it.
  const requests = page.getByRole("region", { name: "Заявки На Закупку" });
  await expect(async () => {
    await page.goto(`/ru/register/elevators/${elevatorId}`);
    await expect(requests.getByText("Contactor ușă")).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await expect(requests.getByText("Новая")).toBeVisible();
  await requests.getByRole("link", { name: /^CA-\d{4}$/ }).click();
  await expect(page).toHaveURL(/\/ru\/procurement\/requests\/[0-9a-f-]{36}$/);
  await expect(page.getByText(`Сервис, ${internalCode}`).first()).toBeVisible();
  await axe(page);

  // Order it from the supplier.
  await page.getByRole("button", { name: "Отметить Заказанной" }).click();
  const order = page.getByRole("dialog");
  await order.getByRole("combobox", { name: /Поставщик/ }).click();
  await order.getByRole("combobox", { name: /Поставщик/ }).fill(supplier);
  await page.getByRole("option", { name: supplier }).first().click();
  await order.getByRole("textbox", { name: /Номер Заказа/ }).fill(`PO-${stamp}`);
  await order.getByRole("button", { name: "Отметить Заказанной" }).click();
  await expect(page.getByText("Отмечена как заказанная.").first()).toBeVisible();
  await expect(page.getByText(supplier).first()).toBeVisible();

  // Receive both pieces.
  await page.getByRole("button", { name: "Принять Товар" }).click();
  const receive = page.getByRole("dialog");
  await expect(receive.getByText(/Contactor ușă · Ещё ожидается 2 buc/)).toBeVisible();
  await receive.getByRole("button", { name: "Принять Товар" }).click();
  await expect(page.getByText("Товар принят.").first()).toBeVisible();
  await expect(page.getByText("Получена").first()).toBeVisible();
  await axe(page);

  // The list's received tab and the elevator page agree.
  await page.goto("/ru/procurement/requests?tab=received");
  await expect(page.getByText(`Сервис, ${internalCode}`).first()).toBeVisible();
  await page.goto(`/ru/register/elevators/${elevatorId}`);
  await expect(requests.getByText("Получена")).toBeVisible();
});
