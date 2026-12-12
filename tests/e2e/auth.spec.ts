import { expect, test } from "@playwright/test";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createAuth, createFirstAdmin } from "../../src/modules/identity";
import { createSecretBox, parseMasterKeys } from "../../src/platform/crypto";

/**
 * Plan row 5 exit check: the first admin sets a password from the emailed
 * link and signs in in ro, ru and en. Needs a production build with a
 * migrated database and the auth environment (E2E_AUTH=1; CI job "Auth e2e").
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const PASSWORD = "a long enough e2e password";
const email = `admin-${Date.now()}@lift.local`;

async function firstAdminLink(): Promise<string> {
  const env = process.env;
  const pool = new Pool({ connectionString: env.DATABASE_URL, max: 2 });
  try {
    const db = drizzle(pool);
    const box = createSecretBox(parseMasterKeys(env.CREDENTIALS_MASTER_KEY!));
    const appUrl = env.APP_URL!;
    // Re-runnable on one database: retire admins from earlier runs, forget their login attempts.
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE email LIKE 'admin-%@lift.local'`,
    );
    await db.execute(sql`DELETE FROM identity.rate_limit`);
    const auth = createAuth({ db, secret: env.BETTER_AUTH_SECRET!, appUrl, box });
    await createFirstAdmin(db, auth, { name: "E2E Admin", email, locale: "ro" }, { box, appUrl });
    // What the worker would send: open the sealed link of the queued delivery.
    const { rows } = await db.execute<{
      id: string;
      secret_ciphertext: Buffer;
      secret_nonce: Buffer;
      secret_key_version: number;
    }>(sql`SELECT id, secret_ciphertext, secret_nonce, secret_key_version
             FROM notifications.delivery WHERE recipient = ${email}`);
    const row = rows[0]!;
    const { link } = JSON.parse(
      box.open(
        {
          ciphertext: row.secret_ciphertext,
          nonce: row.secret_nonce,
          keyVersion: row.secret_key_version,
        },
        `delivery:${row.id}`,
      ),
    ) as { link: string };
    const url = new URL(link);
    return url.pathname + url.search;
  } finally {
    await pool.end();
  }
}

test("a signed-out visitor is sent to the sign-in page", async ({ page }) => {
  await page.goto("/ro");
  await expect(page).toHaveURL(/\/ro\/login\?next=%2Fro$/);
  await expect(page.getByRole("button", { name: "Intrare" })).toBeVisible();
});

test("the first admin sets a password and signs in in ro, ru and en", async ({ page }) => {
  await page.goto(await firstAdminLink());
  await page.getByLabel("Parolă nouă").fill(PASSWORD);
  await page.getByLabel("Repetați parola").fill(PASSWORD);
  await page.getByRole("button", { name: "Salvează parola" }).click();
  await expect(page.getByText("Parola este salvată")).toBeVisible();

  const labels = {
    ro: {
      identifier: "E-mail sau număr de telefon",
      password: "Parolă",
      submit: "Intrare",
      out: "Ieșire",
    },
    ru: {
      identifier: "Почта или номер телефона",
      password: "Пароль",
      submit: "Войти",
      out: "Выйти",
    },
    en: {
      identifier: "Email or phone number",
      password: "Password",
      submit: "Sign in",
      out: "Sign out",
    },
  } as const;
  for (const [locale, l] of Object.entries(labels)) {
    await page.goto(`/${locale}/login`);
    await page.getByLabel(l.identifier).fill(email);
    await page.getByRole("textbox", { name: l.password, exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: l.submit }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}$`));
    await expect(page.getByTestId("signed-in-role")).toContainText("admin");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await page.getByRole("button", { name: l.out }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/login`));
  }
});

test("a wrong password shows an error and an outside next is ignored", async ({ page }) => {
  await page.goto("/en/login?next=//evil.example/steal");
  await page.getByLabel("Email or phone number").fill(email);
  await page
    .getByRole("textbox", { name: "Password", exact: true })
    .fill("not the password at all");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email, phone number or password is wrong.")).toBeVisible();

  await page.getByRole("textbox", { name: "Password", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/en$/);
});

test("pages carry a nonce CSP", async ({ request }) => {
  const response = await request.get("/en/login");
  const csp = response.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
});
