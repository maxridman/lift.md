import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedServicedElevator } from "./support/register-db";

/**
 * M2 plan row 4 exit check on a phone, in Russian: a visit with a photo and
 * a "stopped" report from the elevator page, both in the history; the open
 * stop then offers "back in service". Needs the worker (it checks uploads)
 * and the object storage reachable from the browser.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database, the worker and object storage");

const stamp = Date.now();
const email = `field-${stamp}@lift.local`;

// A real 1x1 PNG: the worker checks the magic bytes.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

test("a technician logs a visit with a photo and reports the elevator stopped", async ({
  page,
}) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Field ${stamp}`));
  const { elevatorId, internalCode } = await seedServicedElevator(
    email,
    `FS${String(stamp).slice(-6)}`,
  );
  await signIn(page, email, "ru", {
    identifier: "Почта или номер телефона",
    password: "Пароль",
    submit: "Войти",
  });
  await page.goto(`/ru/m/elevators/${elevatorId}`);
  await expect(page.getByRole("heading", { name: internalCode })).toBeVisible();
  await expect(page.getByText("Пока ничего не записано")).toBeVisible();

  // A visit with a photo: the upload goes straight to the storage, then the server checks it.
  await page.getByRole("button", { name: "Записать визит" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByLabel("Что сделано").fill("Смазка направляющих, проверка дверей");
  await drawer
    .getByTestId("file-uploader-input")
    .setInputFiles({ name: "kabina.png", mimeType: "image/png", buffer: PNG });
  await expect(drawer.getByText("Готово")).toBeVisible({ timeout: 30_000 });
  await drawer.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Визит сохранён").first()).toBeVisible();
  const history = page.getByTestId("servicing-history");
  await expect(history.getByText("Смазка направляющих, проверка дверей")).toBeVisible();
  await expect(history.getByRole("img", { name: "kabina.png" })).toBeVisible();

  // "Stopped": the stop shows on top and the button turns into "back in service".
  await page.getByRole("button", { name: "Лифт остановлен" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Остановка отправлена").first()).toBeVisible();
  await expect(page.getByText("Стоит с")).toBeVisible();
  await expect(history.getByText("Остановлен: Поломка")).toBeVisible();
  await expect(page.getByRole("button", { name: "Снова работает" })).toBeVisible();

  // A part, price left for the office.
  await page.getByRole("button", { name: "Запросить запчасть" }).click();
  await page
    .getByRole("dialog")
    .getByRole("textbox", { name: "Запчасть", exact: true })
    .fill("Ролик двери");
  await page.getByRole("dialog").getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Запчасть запрошена").first()).toBeVisible();
  await expect(history.getByText("Запчасть: Ролик двери")).toBeVisible();

  await page.waitForLoadState("networkidle");
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
});
