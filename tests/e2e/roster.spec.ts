import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { createUser } from "../factories/identity";
import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedServicedElevator, withActor } from "./support/register-db";

/**
 * Maintenance Roster (CRM revision 2 PR C, ADR-081, plan criterion 7): the
 * Head of Servicing (here the Global Admin) plans a visit for a technician;
 * the week shows it as Planned.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `roster-${stamp}@lift.local`;

test("plans a visit on the maintenance roster", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Roster ${stamp}`));
  const { internalCode } = await seedServicedElevator(email, `RS${String(stamp).slice(-6)}`);
  const techId = await withActor(email, (db) => createUser(db, { role: "technician" }));
  const techName = `Test ${techId.slice(-6)}`;
  await signIn(page, email);

  await page.goto("/en/servicing/roster");
  await expect(page.getByRole("heading", { name: "Maintenance Roster" })).toBeVisible();
  await expect(page.getByRole("row", { name: new RegExp(techName) })).toBeVisible();
  await page.getByRole("button", { name: "Plan Visit" }).click();
  const drawer = page.getByRole("dialog", { name: "Plan Visit" });
  for (const [field, value] of [
    [/Technician/, techName],
    [/Elevator/, internalCode],
  ] as const) {
    await drawer.getByRole("combobox", { name: field }).click();
    await drawer.getByRole("combobox", { name: field }).fill(value);
    await page
      .getByRole("option", { name: new RegExp(value) })
      .first()
      .click();
  }
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Visit planned").first()).toBeVisible();
  const row = page.getByRole("row", { name: new RegExp(techName) });
  await expect(row.getByRole("link", { name: internalCode })).toBeVisible();
  await expect(row.getByText("Planned")).toBeVisible();

  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
});
