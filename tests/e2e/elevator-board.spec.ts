import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedFieldReports, seedServicedElevator } from "./support/register-db";

/**
 * Elevator Board (ADR-077, plan criterion 4): the Head of Servicing finds a
 * broken elevator, confirms its stop and sets it to Out of Service (still billed);
 * the day on the month strip turns from red to yellow (stopped, still billed).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `board-${stamp}@lift.local`;

test("the Head of Servicing works a broken elevator on the board", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Board ${stamp}`));
  const { elevatorId, internalCode } = await seedServicedElevator(
    email,
    `EB${String(stamp).slice(-6)}`,
  );
  await seedFieldReports(email, elevatorId);
  await signIn(page, email);

  await page.goto(`/en/servicing/board?q=${internalCode}`);
  await expect(page.getByRole("heading", { name: "Elevator Board" })).toBeVisible();
  await page.getByRole("button", { name: /^Broken/ }).click();
  await expect(page.getByText(internalCode).first()).toBeVisible();
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      axe.violations.map((v) => v.id),
      scheme,
    ).toEqual([]);
  }

  await page.getByRole("button", { name: "Board", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(internalCode) }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("button", { name: "Confirm" }).click();
  // Red once confirmed and excluded; yellow (still billed) after "Out of Service" (ADR-077).
  const broken = drawer.getByRole("radio", { name: /^Broken/ });
  await expect(broken).toBeChecked();
  const today = drawer
    .locator('[data-slot="month-strip"] [data-state]:not([data-state="future"])')
    .last();
  await expect(today).toHaveAttribute("data-state", "excluded");
  await expect(today).toHaveAttribute("title", /excluded from billing/);
  await drawer.getByRole("radio", { name: /^Out of Service/ }).click();
  await expect(today).toHaveAttribute("data-state", "billed");
  await expect(today).toHaveAttribute("title", /still billed/);
  await expect(drawer.getByRole("button", { name: "Back in Service" })).toBeVisible();
});
