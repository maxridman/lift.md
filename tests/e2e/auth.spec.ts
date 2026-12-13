import { expect, test } from "@playwright/test";

import {
  dbNow,
  forgetLoginAttempts,
  freshFirstAdmin,
  passCodeIfAsked,
  PASSWORD,
  setPasswordFromLink,
  signIn,
  signOut,
} from "./support/auth-db";

/**
 * Plan row 5 exit check: the first admin sets a password from the emailed
 * link and signs in in ro, ru and en. Needs a production build with a
 * migrated database and the auth environment (E2E_AUTH=1; CI job "Auth e2e").
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const email = `admin-${Date.now()}@lift.local`;

test("a signed-out visitor is sent to the sign-in page", async ({ page }) => {
  await page.goto("/ro");
  await expect(page).toHaveURL(/\/ro\/login\?next=%2Fro$/);
  await expect(page.getByRole("button", { name: "Intrare" })).toBeVisible();
});

test("the first admin sets a password and signs in in ro, ru and en", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email));

  const labels = {
    ro: {
      identifier: "E-mail sau număr de telefon",
      password: "Parolă",
      submit: "Intrare",
      menu: /meniul utilizatorului/,
      out: "Ieșire",
    },
    ru: {
      identifier: "Почта или номер телефона",
      password: "Пароль",
      submit: "Войти",
      menu: /меню пользователя/,
      out: "Выйти",
    },
    en: {
      identifier: "Email or phone number",
      password: "Password",
      submit: "Sign in",
      menu: /user menu/,
      out: "Sign out",
    },
  } as const;
  for (const [locale, l] of Object.entries(labels)) {
    // The user's saved language is set to the page's language first: sign-in
    // opens the app in the saved language (preferences.spec.ts).
    await signIn(page, email, locale as keyof typeof labels, l);
    // The Global Admin holds the overview permission, so home opens the overview (M7).
    await expect(page).toHaveURL(new RegExp(`/${locale}/overview$`));
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await signOut(page, l.menu, l.out);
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
  const since = await dbNow();
  await page.getByRole("button", { name: "Sign in" }).click();
  await passCodeIfAsked(page, email, since);
  await expect(page).toHaveURL(/\/en(\/overview)?$/);
});

test("an admin needs the emailed code: a wrong one is refused, the right one gets in", async ({
  page,
}) => {
  // The tests above already used this machine's 5 sign-ins per 15 minutes.
  await forgetLoginAttempts();
  await page.goto("/en/login");
  await page.getByLabel("Email or phone number").fill(email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(PASSWORD);
  const since = await dbNow();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Enter the code")).toBeVisible();
  await expect(page.getByText("The code is on its way. It works for 5 minutes.")).toBeVisible();
  // No session yet: the app still sends a visitor to the sign-in page.
  const other = await page.context().newPage();
  await other.goto("/en");
  await expect(other).toHaveURL(/\/en\/login/);
  await other.close();

  await page.getByLabel("Code from the email").fill("000000");
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("The code is wrong.", { exact: false })).toBeVisible();
  await passCodeIfAsked(page, email, since);
  await expect(page).toHaveURL(/\/en(\/overview)?$/);
});

test("pages carry a nonce CSP", async ({ request }) => {
  const response = await request.get("/en/login");
  const csp = response.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
});

test("the set-password page switches language, keeps the link and drops non-Latin characters", async ({
  page,
}) => {
  // A well-formed but unknown token: the page only checks its shape.
  const token = "t".repeat(20);
  await page.goto(`/ro/reset-password?token=${token}`);
  await page
    .getByRole("navigation", { name: "Limba" })
    .getByRole("button", { name: "Русский" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/ru/reset-password\\?token=${token}$`));
  const field = page.getByLabel("Новый пароль");
  await field.pressSequentially("Пароль1Ab");
  await expect(field).toHaveValue("1Ab");
  await expect(page.getByText("Разрешены только латинские буквы", { exact: false })).toBeVisible();
  await field.fill("Abcdefg1");
  await expect(page.getByRole("listitem").filter({ hasText: "Не меньше 8 символов" })).toHaveClass(
    /text-success/,
  );
});
