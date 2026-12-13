import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedProjectSite } from "./support/register-db";

/**
 * M6 phase 3 exit check (Romanian screens): a lead for a prospect is
 * created, qualified with a client's building, moved on the board from the
 * keyboard menu, a vendor specification is requested and received with its
 * file, and the history tells the story. Needs the auth environment
 * (E2E_AUTH=1) and the worker (the upload check).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const email = `sales-${stamp}@lift.local`;
const name = `Vânzări ${stamp}`;
const title = `Bloc Dacia ${stamp}`;

// A real 1x1 PNG: the worker checks the magic bytes.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("a lead becomes a qualified opportunity with a vendor specification", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, name));
  await signIn(page, email);
  const { clientName } = await seedProjectSite(email, String(stamp));

  await page.goto("/ro/sales");
  await expect(page.getByRole("heading", { level: 1, name: "Vânzări" })).toBeVisible();
  await axe(page);
  await page.getByRole("button", { name: "Lead Nou" }).click();
  const create = page.getByRole("dialog", { name: "Lead Nou" });
  await create.getByRole("textbox", { name: /^Titlu/ }).fill(title);
  await create.getByRole("textbox", { name: /^Solicitant/ }).fill("Asociația Dacia");
  await create.getByRole("button", { name: "Salvează" }).click();
  await expect(page).toHaveURL(/\/ro\/sales\/opportunities\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(title) })).toBeVisible();
  const url = page.url();

  // Qualify with the client's building.
  await page.getByRole("button", { name: "Califică" }).click();
  const qualify = page.getByRole("dialog", { name: "Califică" });
  await qualify.getByRole("combobox", { name: /Client și Clădire/ }).click();
  await qualify.getByRole("combobox", { name: /Client și Clădire/ }).fill(clientName);
  await page
    .getByRole("option", { name: new RegExp(clientName) })
    .first()
    .click();
  await qualify.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText("Calificată").first()).toBeVisible();

  // Keyboard path on the board: the card's menu moves it to Specification.
  await page.goto("/ro/sales");
  const board = page.locator("[data-slot=kanban-board]");
  await board.getByRole("button", { name: new RegExp(`^Mutați OP-\\d+ ${title}`) }).click();
  await page.getByRole("menuitem", { name: "Mutați în Specificație" }).click();
  await expect(page.getByText("Mutat").first()).toBeVisible();
  await expect(
    board
      .getByRole("group", { name: /Specificație/ })
      .getByRole("link", { name: new RegExp(title) }),
  ).toBeVisible();

  // A vendor specification is asked for, then arrives with its file.
  await page.goto(url);
  await page.getByRole("button", { name: "Cere Specificație" }).click();
  const ask = page.getByRole("dialog", { name: "Cere Specificație" });
  await ask.getByRole("textbox", { name: /^Furnizor/ }).fill("Furnizor A");
  await ask.getByRole("textbox", { name: /^Cerințe/ }).fill("9 opriri, 630 kg, 1 m/s");
  await ask.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText("Cerere înregistrată").first()).toBeVisible();
  await page.getByRole("button", { name: "Specificație Primită" }).click();
  const receive = page.getByRole("dialog", { name: "Specificație Primită" });
  await receive
    .getByTestId("file-uploader-input")
    .setInputFiles({ name: "specificatie.png", mimeType: "image/png", buffer: PNG });
  await expect(receive.getByText("Gata")).toBeVisible({ timeout: 30_000 });
  await receive.getByRole("button", { name: "Salvează" }).click();
  await expect(page.getByText("Specificație înregistrată").first()).toBeVisible();
  const specs = page.getByRole("list", { name: "Specificații de la Furnizori" });
  await expect(specs.getByText("Primită")).toBeVisible();
  await expect(specs.getByRole("link", { name: /specificatie.png/ })).toBeVisible();
  await axe(page);

  await page.getByRole("tab", { name: "Istoric" }).click();
  await expect(page.getByText("A cerut specificație de la Furnizor A")).toBeVisible();
  await expect(page.getByText("Specificația de la Furnizor A a fost primită")).toBeVisible();
  await expect(page.getByText("A mutat-o din Calificată în Specificație")).toBeVisible();
  await axe(page);
});
