import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedFieldReports, seedServicedElevator } from "./support/register-db";

/**
 * M2 plan row 4 in the office: the Head of Servicing confirms a reported stop
 * and approves a requested part with its price; both leave the queues and
 * show in the elevator's servicing history.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `queues-${stamp}@lift.local`;

test("the office confirms a stop and approves a part", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Queues ${stamp}`));
  const { elevatorId, internalCode } = await seedServicedElevator(
    email,
    `SQ${String(stamp).slice(-6)}`,
  );
  await seedFieldReports(email, elevatorId);
  await signIn(page, email);

  await page.goto("/en/servicing/idle-periods");
  await expect(page.getByRole("heading", { name: "Stops to confirm" })).toBeVisible();
  // Two columns: a confirmed stop leaves "Stops to confirm" but stays in "Stopped now" until it ends.
  const stop = page
    .locator("#to-confirm")
    .getByTestId("queue-row")
    .filter({ hasText: internalCode });
  await expect(stop.getByText("Breakdown")).toBeVisible();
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
  await stop.getByRole("button", { name: "Confirm" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Stop confirmed").first()).toBeVisible();
  await expect(stop).toHaveCount(0);

  await page.goto("/en/servicing/parts");
  const part = page.getByTestId("queue-row").filter({ hasText: internalCode });
  await expect(part.getByText("Contactor ușă")).toBeVisible();
  await expect(part.getByText("No price yet")).toBeVisible();
  await part.getByRole("button", { name: "Approve" }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("textbox", { name: /Unit price/ }).fill("350,00");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Part approved").first()).toBeVisible();
  await expect(part).toHaveCount(0);

  await page.goto(`/en/register/elevators/${elevatorId}`);
  const history = page.getByTestId("servicing-history");
  await expect(history.getByText("Stopped: Breakdown")).toBeVisible();
  await expect(history.getByText("Confirmed")).toBeVisible();
  await expect(history.getByText("Part: Contactor ușă")).toBeVisible();
  await expect(history.getByText("Approved")).toBeVisible();
});
