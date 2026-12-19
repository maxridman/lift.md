import { expect, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { stubMapTiles } from "./support/map-tiles";
import { seedServicedElevator } from "./support/register-db";

/**
 * Elevator map on a phone (ADR-071): "I'm here" on a lift's phone page sets
 * the building's pin from the phone's position after one confirmation (no
 * approval), and "Lifts near me" lists that building first, with its
 * distance. Geolocation is mocked; map styles are stubbed.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `map-phone-${stamp}@lift.local`;
const here = { latitude: 47.0245, longitude: 28.8323, accuracy: 9 };

test("I'm here sets the pin, and Lifts near me finds the building", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation(here);
  await stubMapTiles(page);
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Map Phone ${stamp}`));
  const tag = `MF${String(stamp).slice(-6)}`;
  const { elevatorId, internalCode } = await seedServicedElevator(email, tag);
  await signIn(page, email);

  await page.goto(`/en/m/elevators/${elevatorId}`);
  // Location folds on the phone page (Max 2026-12-14, PR #118).
  await page.getByText("Location", { exact: true }).click();
  await expect(page.getByText("No location yet")).toBeVisible();
  await page.getByRole("button", { name: "I'm here: set location" }).click();
  const dialog = page.getByRole("dialog", { name: "Set the building's pin where you stand?" });
  await expect(dialog.getByText("Your phone is accurate to about 9 m.")).toBeVisible();
  await dialog.getByRole("button", { name: "Set pin here" }).click();
  await expect(page.getByText("Pin saved")).toBeVisible();
  await expect(page.getByText("Set on site from a phone")).toBeVisible();

  // The field home sends office roles (this Global Admin) to the CRM (Max
  // 2026-12-19), so open "Lifts near me" directly.
  await page.goto("/en/m");
  await expect(page).not.toHaveURL(/\/en\/m$/);
  await page.goto("/en/m/map");
  await page.getByRole("button", { name: "Find me" }).click();
  const nearest = page.getByRole("link", { name: new RegExp(internalCode) }).first();
  await expect(nearest).toBeVisible();
  await expect(nearest).toContainText("0 m");
  await nearest.click();
  await expect(page).toHaveURL(new RegExp(`/en/m/elevators/${elevatorId}$`));
});
