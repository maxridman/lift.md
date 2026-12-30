import { expect, test } from "@playwright/test";

import { freshFirstAdmin, linkFor, setPasswordFromLink, signIn, signOut } from "./support/auth-db";
import { openPermissions } from "./support/permissions";

/**
 * Plan row 6 exit check: an admin creates an accountant, who completes
 * onboarding; the admin grants a single permission with a reason. Needs the
 * auth environment (E2E_AUTH=1; CI job "Auth e2e").
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const adminEmail = `admin-users-${stamp}@lift.local`;
/** Typed wrong when the user is created, then corrected with Edit. */
const mistypedEmail = `ana-typo-${stamp}@lift.local`;
const accountantEmail = `ana-${stamp}@lift.local`;

test("an admin creates an accountant, who sets a password and signs in", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(adminEmail, `Admin ${stamp}`));
  await signIn(page, adminEmail);

  // Sections other than the current page's start folded for a Global Admin.
  await page.getByRole("button", { name: "Administration", exact: true }).click();
  await page.getByRole("link", { name: "Users & Roles" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/users$/);
  await expect(page.getByRole("heading", { name: "Users", level: 1 })).toBeVisible();

  await page.getByRole("button", { name: "New user" }).click();
  const drawer = page.getByRole("dialog", { name: "New user" });
  await drawer.getByLabel("Name").fill(`Ana ${stamp}`);
  await drawer.getByLabel("Work email").fill(mistypedEmail);
  await drawer.getByLabel("Phone").fill("069 12");
  await drawer.getByRole("button", { name: "Create and send link" }).click();
  await expect(drawer.getByText("Enter a Moldovan number")).toBeVisible();
  // A local number is enough: the CRM adds +373 (ADR-069, 2026-12-29).
  await drawer.getByLabel("Phone").fill(`069 ${String(stamp).slice(-6)}`);
  await drawer.getByRole("combobox", { name: "Role" }).click();
  await page.getByRole("option", { name: "Accounting" }).click();
  await drawer.getByRole("button", { name: "Create and send link" }).click();
  await expect(page.getByText("User created.")).toBeVisible();
  await expect(drawer).toBeHidden();

  // A second user with the same email is refused on the field.
  await page.getByRole("button", { name: "New user" }).click();
  await drawer.getByLabel("Name").fill("Ana Again");
  await drawer.getByLabel("Work email").fill(mistypedEmail.toUpperCase());
  await drawer.getByRole("button", { name: "Create and send link" }).click();
  await expect(drawer.getByText("A user with this email already exists.")).toBeVisible();
  await drawer.getByRole("button", { name: "Cancel" }).click();
  page.once("dialog", (d) => void d.accept());

  await page
    .getByRole("link", { name: `Ana ${stamp}` })
    .first()
    .click();
  await expect(page.getByRole("heading", { name: `Ana ${stamp}`, level: 1 })).toBeVisible();
  await expect(page.locator('[data-status="invited"]').first()).toBeVisible();

  // Correct the email: a taken one is refused on the field, a free one is saved.
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  const edit = page.getByRole("dialog", { name: `Edit Ana ${stamp}` });
  await edit.getByLabel("Work email").fill(adminEmail);
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit.getByText("A user with this email already exists.")).toBeVisible();
  await edit.getByLabel("Work email").fill(accountantEmail);
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText(accountantEmail)).toBeVisible();

  // The permissions and the history start folded (Max 2026-12-30).
  await expect(page.locator("tr[data-permission]")).toHaveCount(0);
  await expect(page.getByText("Not linked")).toBeVisible();
  await openPermissions(page, "billing", "admin");
  const approve = page.locator('tr[data-permission="billing.statement.approve"]');
  await expect(approve).toHaveAttribute("data-effective", "true");

  // Grant one permission with a reason; the matrix shows it.
  await page.getByRole("button", { name: "Grant: View background jobs" }).click();
  const grant = page.getByRole("dialog", { name: /Grant “View background jobs”/ });
  // The reason is optional (Max 2026-12-12); this one has one, so the matrix shows it.
  await expect(grant.getByText("(optional)").first()).toBeVisible();
  await grant.getByLabel("Reason").fill("Watches the month-end import");
  await grant.getByRole("button", { name: "Grant" }).click();
  await expect(page.getByText("Permission updated")).toBeVisible();
  const jobs = page.locator('tr[data-permission="admin.jobs.read"]');
  await expect(jobs).toHaveAttribute("data-effective", "true");
  await expect(
    jobs.getByText("Watches the month-end import").filter({ visible: true }),
  ).toBeVisible();

  await signOut(page, /user menu/, "Sign out");
  await expect(page).toHaveURL(/\/en\/login/);

  // The accountant follows the emailed link, signs in and has no user admin.
  await setPasswordFromLink(page, await linkFor(accountantEmail));
  await signIn(page, accountantEmail);
  await expect(page.getByTestId("signed-in-role")).toHaveAttribute("data-role", "accounting");
  await expect(page.getByRole("link", { name: "Users" })).toHaveCount(0);
  const response = await page.goto("/en/admin/users");
  expect(response?.status()).toBe(404);
});

test("a Global Admin sets a colleague's photo; the colleague replaces and removes it", async ({
  page,
  browser,
}) => {
  // Any real JPEG: the browser cuts it to a square and redraws it (ADR-120).
  const picture = "public/help/profile/page.en.desktop.jpg";
  const drawn = (img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight];

  await signIn(page, adminEmail);
  await page.goto("/en/admin/users");
  await page
    .getByRole("link", { name: `Ana ${stamp}` })
    .first()
    .click();
  await page.locator('main input[type="file"]').setInputFiles(picture);
  await expect(page.getByText("Photo saved")).toBeVisible();
  const shown = page.locator("main").getByRole("img", { name: `Ana ${stamp}` });
  await expect(shown).toBeVisible();
  expect(await shown.evaluate(drawn)).toEqual([320, 320]);
  const first = await shown.getAttribute("src");

  const other = await browser.newContext();
  const theirs = await other.newPage();
  await signIn(theirs, accountantEmail);
  await theirs.goto("/en/profile");
  const menu = theirs.locator("header img[src*='/photo?v=']").first();
  await expect(menu).toHaveAttribute("src", first ?? "");
  await theirs
    .locator('main input[type="file"]')
    .setInputFiles("public/help/users/list.en.desktop.jpg");
  await expect(theirs.getByText("Photo saved")).toBeVisible();
  await expect(menu).not.toHaveAttribute("src", first ?? "");
  await theirs.locator("main").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(theirs.getByText("Photo removed")).toBeVisible();
  await expect(menu).toHaveCount(0);
  await other.close();
});

test("an admin can't change their own role", async ({ page }) => {
  await signIn(page, adminEmail);
  await page.goto("/en/admin/users");
  await page
    .getByRole("link", { name: `Admin ${stamp}` })
    .first()
    .click();
  await page.getByRole("combobox", { name: "Change role" }).click();
  await page.getByRole("option", { name: "Sales" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Change role" }).click();
  await expect(
    page
      .getByRole("region", { name: "Notifications" })
      .getByText("You can't change your own role or grant yourself a permission.", {
        exact: false,
      }),
  ).toBeVisible();
});

test("a revoke beats the role default, and deactivating signs the user out at once", async ({
  page,
  browser,
}) => {
  // The accountant is signed in on another device.
  const other = await browser.newContext();
  const theirs = await other.newPage();
  await signIn(theirs, accountantEmail);
  await expect(theirs.getByTestId("signed-in-role")).toHaveAttribute("data-role", "accounting");

  await signIn(page, adminEmail);
  await page.goto("/en/admin/users");
  await page
    .getByRole("link", { name: `Ana ${stamp}` })
    .first()
    .click();

  // Email her a reset link; the toast says where it went.
  await page.getByRole("button", { name: "Reset password" }).click();
  await expect(
    page.getByText(`A new password link was sent to ${accountantEmail}.`, { exact: false }),
  ).toBeVisible();

  // Revoke a permission the Accounting role gives by default: the revoke wins.
  await openPermissions(page, "billing");
  const approve = page.locator('tr[data-permission="billing.statement.approve"]');
  await expect(approve).toHaveAttribute("data-effective", "true");
  await page.getByRole("button", { name: "Revoke: Approve statements" }).click();
  const revoke = page.getByRole("dialog", { name: /Revoke “Approve statements”/ });
  await revoke.getByLabel("Reason").fill("Approvals stay with the chief accountant");
  await revoke.getByRole("button", { name: "Revoke" }).click();
  await expect(approve.getByText("Revoked").filter({ visible: true })).toBeVisible();
  await expect(approve).not.toHaveAttribute("data-effective");

  // Deactivate with a reason: their open session ends on the next request.
  await page.getByRole("button", { name: "Deactivate" }).click();
  const dialog = page.getByRole("dialog", { name: `Deactivate Ana ${stamp}?` });
  await dialog.getByRole("textbox", { name: /Reason/ }).fill("Left the company");
  await dialog.getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByText("User deactivated")).toBeVisible();
  await expect(page.locator('[data-status="deactivated"]').first()).toBeVisible();

  await theirs.reload();
  await expect(theirs).toHaveURL(/\/login/);
  await other.close();
});
