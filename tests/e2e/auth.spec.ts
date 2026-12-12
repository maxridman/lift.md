import { expect, test } from "@playwright/test";

import { freshFirstAdmin, PASSWORD, setPasswordFromLink, signOut } from "./support/auth-db";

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
    await page.goto(`/${locale}/login`);
    await page.getByLabel(l.identifier).fill(email);
    await page.getByRole("textbox", { name: l.password, exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: l.submit }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}$`));
    await expect(page.getByTestId("signed-in-role")).toHaveAttribute("data-role", "admin");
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
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/en$/);
});

test("pages carry a nonce CSP", async ({ request }) => {
  const response = await request.get("/en/login");
  const csp = response.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
});
