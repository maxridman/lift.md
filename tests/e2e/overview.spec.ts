import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * M7 phase 7 exit check (Romanian screens): home opens the overview for
 * management; a new lead shows on the overview only after "Refresh now"
 * (the worker refreshes), and its figure opens the sales list filtered to
 * the same leads. Axe in light and dark, and on a phone-sized viewport.
 * Needs the auth environment (E2E_AUTH=1) and the worker.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `overview-${stamp}@lift.local`;
const title = `Lead prezentare ${stamp}`;

async function axe(page: Page) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForFunction(() =>
      document
        .getAnimations()
        // The AI assistant button pulses without end (ADR-115).
        .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
    );
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
      scheme,
    ).toEqual([]);
  }
}

const leadsCard = (page: Page) => page.getByRole("link", { name: /Lead-uri Noi/ });
const leadsCount = async (page: Page) =>
  Number((await leadsCard(page).locator(".text-kpi").textContent())?.trim() ?? "NaN");

test("the overview refreshes on request and its figures open the lists behind them", async ({
  page,
}) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Prezentare ${stamp}`));
  test.setTimeout(240_000);
  await signIn(page, email);
  // Home opens the overview for those who hold its permission.
  await expect(page).toHaveURL(/\/en\/overview$/);
  await page.goto("/ro/overview");
  await expect(page.getByRole("heading", { level: 1, name: "Prezentare Generală" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await axe(page);
  await page.emulateMedia({ colorScheme: "light" });

  // Make the figures current first, so the lead below is the only change.
  const refresh = page.getByRole("button", { name: "Actualizează Acum" });
  const asOf = page.getByText("Cifre la").locator("time");
  const refreshed = async () => {
    const before = (await asOf.count()) ? await asOf.getAttribute("datetime") : null;
    await refresh.click();
    await expect(page.getByText(/Actualizarea a început|Prea multe cereri/).first()).toBeVisible();
    // A refresh within the last minute is refused: wait it out and try once more.
    if (
      await page
        .getByText(/Prea multe cereri/)
        .first()
        .isVisible()
    ) {
      await page.waitForTimeout(61_000);
      await refresh.click();
    }
    await expect
      .poll(async () => ((await asOf.count()) ? await asOf.getAttribute("datetime") : null), {
        timeout: 60_000,
      })
      .not.toBe(before);
  };
  await refreshed();
  const before = await leadsCount(page);

  // A new lead from the sales board.
  await page.goto("/ro/sales");
  await page.getByRole("button", { name: "Lead Nou" }).click();
  const create = page.getByRole("dialog", { name: "Lead Nou" });
  await create.getByRole("textbox", { name: /^Titlu/ }).fill(title);
  await create.getByRole("textbox", { name: /^Solicitant/ }).fill("Asociația Prezentare");
  // A lead needs a contact and a source (CRM revision 2, ADR-079).
  await create.getByLabel(/^Telefon/).fill("+373 69 123 456");
  await create.getByRole("combobox", { name: /^Sursă/ }).click();
  await page.getByRole("option", { name: "Telefon" }).click();
  await create.getByRole("button", { name: "Salvează" }).click();
  await expect(page).toHaveURL(/\/ro\/sales\/opportunities\//);

  // Not on the overview until it refreshes.
  await page.goto("/ro/overview");
  expect(await leadsCount(page)).toBe(before);
  await page.waitForTimeout(61_000);
  await refreshed();
  await expect.poll(() => leadsCount(page), { timeout: 30_000 }).toBe(before + 1);

  // The figure opens the sales list with the same leads, the new one among them.
  await leadsCard(page).click();
  await expect(page).toHaveURL(/\/ro\/sales\?view=list&f\.created=/);
  await expect(page.getByRole("link", { name: /OP-/ }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: title })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Listă/, selected: true })).toBeVisible();

  // Phone-sized.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ro/overview");
  await expect(page.getByRole("heading", { level: 1, name: "Prezentare Generală" })).toBeVisible();
  await axe(page);
});
