import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { stubMapTiles } from "./support/map-tiles";
import { seedServicedElevator } from "./support/register-db";

/**
 * Elevator map (ADR-071): a lift without a location shows "No location yet";
 * placing the pin on the lift's page applies at once (no approval) and marks
 * it checked; Register > Map then lists the building, and selecting it shows
 * its lifts. Map styles are stubbed so the spec needs no internet.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

const stamp = Date.now();
const email = `map-${stamp}@lift.local`;

test("a pin placed on the lift's page shows on the register map", async ({ page }) => {
  await stubMapTiles(page);
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Map ${stamp}`));
  const tag = `MP${String(stamp).slice(-6)}`;
  const { elevatorId, internalCode } = await seedServicedElevator(email, tag);
  await signIn(page, email);

  await page.goto(`/en/register/elevators/${elevatorId}`);
  await expect(page.getByRole("heading", { name: "Location" })).toBeVisible();
  await expect(page.getByText("No location yet")).toBeVisible();

  await page.getByRole("button", { name: "Set on map" }).click();
  const dialog = page.getByRole("dialog", { name: "Set on map" });
  const picker = dialog.getByRole("region", { name: "Pick the building's location" });
  await expect(picker).toHaveAttribute("data-map-state", "ready", { timeout: 20_000 });
  const box = (await picker.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2 - 20);
  await expect(dialog.getByText(/^47\.\d{6}, 28\.\d{6}$/)).toBeVisible();
  await dialog.getByRole("button", { name: "Save pin" }).click();
  await expect(page.getByText("Pin saved")).toBeVisible();
  await expect(page.getByText("Checked", { exact: true })).toBeVisible();
  await expect(page.getByText("Placed in the office")).toBeVisible();
  await axe(page);

  await page.getByRole("link", { name: "Open on map" }).click();
  await expect(page).toHaveURL(/\/en\/register\/map\?building=/);
  await expect(page.getByRole("heading", { name: "Map", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Map of elevators" })).toBeVisible();
  // The building opened from the link is selected and shows its lift.
  await expect(page.getByRole("link", { name: internalCode })).toBeVisible();
  await axe(page);

  await page.getByRole("searchbox", { name: "Search address, client or lift" }).fill(tag);
  await expect(page.getByRole("heading", { name: /^1 building shown$/ })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search address, client or lift" }).fill("no-such-x");
  await expect(page.getByText("No buildings match these filters.")).toBeVisible();
});
