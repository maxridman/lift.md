import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { sql } from "drizzle-orm";

import { seedDemoTenders } from "../../scripts/seed/demo-tenders";
import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { withActor } from "./support/register-db";

/**
 * MTender tenders (ADR-095), in Russian: the procurement department sees
 * the suggestions, chooses Participate, fills in the participation and
 * sends the tender back to suggestions (so the spec can run again). Needs
 * the auth environment (E2E_AUTH=1).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `tenders-${stamp}@lift.local`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("procurement joins a suggested tender and fills in the participation", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Тендеры ${stamp}`));
  const { id, title } = await withActor(email, async (db, actor) => {
    await seedDemoTenders(db, actor);
    const { rows } = await db.execute<{ id: string; title: string }>(
      sql`SELECT id, title FROM tenders.tender WHERE decision = 'suggested' ORDER BY ocid LIMIT 1`,
    );
    return rows[0]!;
  });
  await signIn(page, email, "ru", {
    identifier: "Почта или номер телефона",
    password: "Пароль",
    submit: "Войти",
  });

  await page.goto("/ru/procurement/tenders?tab=closed");
  await expect(page.getByRole("heading", { level: 1, name: "Тендеры" })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Предложения/ })).toBeVisible();
  await axe(page);

  await page.goto(`/ru/procurement/tenders/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByRole("link", { name: "Открыть в MTender" })).toHaveAttribute(
    "href",
    /^https:\/\/mtender\.gov\.md\/tenders\/ocds-/,
  );
  await page.getByRole("button", { name: "Участвуем" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Участвуем" }).click();
  await expect(page.getByText("Отмечено: участвуем.").first()).toBeVisible();

  await page.getByRole("button", { name: "Заполнить участие" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel(/^Площадка/).click();
  await page.getByRole("option", { name: "achizitii.md" }).click();
  await form.getByRole("textbox", { name: /^Заметки/ }).fill(`E2E ${stamp}`);
  await form.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Участие сохранено.").first()).toBeVisible();
  await expect(page.getByText(`E2E ${stamp}`)).toBeVisible();
  await axe(page);

  await page.goto("/ru/procurement/tenders?tab=participating");
  await expect(page.getByRole("link", { name: title }).first()).toBeVisible();
  await page.goto(`/ru/procurement/tenders/${id}`);

  await page.getByRole("button", { name: "Вернуть в предложения" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Вернуть в предложения" }).click();
  await expect(page.getByText("Возвращён в предложения.").first()).toBeVisible();
});
