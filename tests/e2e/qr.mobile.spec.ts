import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  dbNow,
  freshFirstAdmin,
  passCodeIfAsked,
  PASSWORD,
  setPasswordFromLink,
} from "./support/auth-db";
import { rotateSticker, scanCount, seedServicedElevator } from "./support/register-db";

/**
 * Plan row 11 exit check on a phone: a logged-out scan shows only the login
 * page (with the sticker hint), signing in opens the elevator page and logs
 * the scan, and a replaced sticker says so and logs nothing. Runs in Russian
 * (plan row 12: QR scan and rotation on a phone in ru).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `qr-${stamp}@lift.local`;
const tag = `QR${String(stamp).slice(-6)}`;

test("a sticker scan in Russian opens the elevator page; a replaced sticker says so", async ({
  page,
}) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `QR ${stamp}`));
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  await drizzle(pool).execute(sql`UPDATE identity."user" SET locale = 'ru' WHERE email = ${email}`);
  await pool.end();
  const { elevatorId, internalCode, token } = await seedServicedElevator(email, tag);
  await page.context().clearCookies();

  // Logged out: the login page, the sticker hint, nothing about the elevator.
  await page.goto(`/e/${token}`);
  await expect(page).toHaveURL(/\/login\?next=%2Fe%2F/);
  await expect(page.getByText("lift.md").first()).toBeVisible();
  await expect(page.getByText(internalCode)).toHaveCount(0);

  // Sign in on that page: the scan continues to the elevator, in the user's language.
  await page.getByRole("textbox").first().fill(email);
  await page.locator('input[type="password"]').fill(PASSWORD);
  const since = await dbNow();
  await page.locator('button[type="submit"]').click();
  // A Global Admin gets the emailed code step (ADR-068) before the scan continues.
  await passCodeIfAsked(page, email, since);
  await expect(page).toHaveURL(new RegExp(`/ru/m/elevators/${elevatorId}$`));
  await expect(page.getByRole("heading", { name: internalCode })).toBeVisible();
  expect(await scanCount(elevatorId)).toBe(1);
  await page.waitForLoadState("networkidle");
  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);

  // The sticker is replaced: the old one opens nothing and logs nothing; the new one works.
  const fresh = await rotateSticker(email, elevatorId);
  await page.goto(`/e/${token}`);
  await expect(page).toHaveURL(/\/ru\/m\/scan\/replaced$/);
  await expect(page.getByRole("heading", { name: "Наклейка заменена" })).toBeVisible();
  expect(await scanCount(elevatorId)).toBe(1);
  await page.goto(`/e/${fresh}`);
  await expect(page.getByRole("heading", { name: internalCode })).toBeVisible();
  expect(await scanCount(elevatorId)).toBe(2);
});
