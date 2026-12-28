import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, grantPermissions, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * Plan row 9 exit check: the chain from client to fee is entered in the UI
 * (client, building, elevator, contract, coverage, monthly fee), the global
 * search finds the records, and the register screens pass axe in both
 * themes. Needs the auth environment (E2E_AUTH=1; CI job "Auth e2e").
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const adminEmail = `register-${stamp}@lift.local`;
const clientName = `Asociația Test ${stamp}`;
const street = `str. Testului ${String(stamp).slice(-5)}`;
const contractNo = `SRV-${String(stamp).slice(-6)}`;

/** A valid IDNO (weights 7, 3, 1) unique to this run. */
function idno(): string {
  const base = `100${String(stamp).slice(-9)}`;
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < 12; i += 1) sum += Number(base[i]) * weights[i % 3]!;
  return base + String(sum % 10);
}

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

let clientUrl = "";
let contractUrl = "";

test("the register chain from client to fee is entered in the UI", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(adminEmail, `Register ${stamp}`));
  // An admin's role covers clients only; buildings, elevators, contracts and fees belong to
  // accounting and servicing (docs/SECURITY.md section 2), so this run grants them.
  await grantPermissions(adminEmail, [
    "register.building.write",
    "register.elevator.write",
    "register.contract.write",
    "register.fee.write",
  ]);
  await signIn(page, adminEmail);

  // Sections other than the current page's start folded for a Global Admin.
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await page.getByRole("link", { name: "Clients" }).first().click();
  await expect(page).toHaveURL(/\/en\/register\/clients$/);
  await expect(page.getByRole("heading", { name: "Clients", level: 1 })).toBeVisible();

  // Client
  await page.getByRole("button", { name: "Add Client" }).click();
  const newClient = page.getByRole("dialog", { name: "Add Client" });
  await newClient.getByLabel("Legal name").fill(clientName);
  await newClient.getByLabel("IDNO").fill("123");
  await newClient.getByLabel("Legal address").fill(`${street}, Chișinău`);
  await newClient.getByRole("button", { name: "Save" }).click();
  await expect(newClient.getByText("IDNO has 13 digits")).toBeVisible();
  await newClient.getByLabel("IDNO").fill(idno());
  await newClient.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: clientName, level: 1 })).toBeVisible();
  clientUrl = page.url();

  // Building and elevator
  await page.getByRole("button", { name: "Add building" }).click();
  const building = page.getByRole("dialog", { name: "Add building" });
  await building.getByLabel("Street and number").fill(street);
  await building.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Building added").first()).toBeVisible();
  await expect(page.getByText(street).first()).toBeVisible();

  await page.getByRole("button", { name: "Add elevator" }).click();
  const elevator = page.getByRole("dialog", { name: "Add elevator" });
  await elevator.getByLabel("Entrance").fill("scara 1");
  await elevator.getByLabel("Manufacturer").fill("Otis");
  await elevator.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Elevator added").first()).toBeVisible();

  // Contract
  await page.getByRole("tab", { name: /Contracts/ }).click();
  await page.getByRole("button", { name: "New contract" }).click();
  const contract = page.getByRole("dialog", { name: "New contract" });
  await contract.getByLabel("Number").fill(contractNo);
  await contract.getByLabel("Signed on").fill("10.01.2026");
  await contract.getByLabel("Signed on").press("Tab");
  await contract.getByLabel("Valid from").fill("01.01.2026");
  await contract.getByLabel("Valid from").press("Tab");
  await contract.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("heading", { name: `Contract ${contractNo}`, level: 1 }),
  ).toBeVisible();
  contractUrl = page.url();

  // Coverage
  await page.getByRole("button", { name: "Add elevator" }).click();
  const attach = page.getByRole("dialog", { name: "Add elevator" });
  await attach.getByRole("combobox", { name: "Elevator" }).click();
  await page.getByRole("option").first().click();
  await attach.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Elevator added to the contract").first()).toBeVisible();

  // Fee
  await page.getByRole("button", { name: "Set fee" }).click();
  const fee = page.getByRole("dialog", { name: "Set fee" });
  await fee.getByRole("textbox", { name: /Monthly fee/ }).fill("1 234,56");
  await fee.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Fee saved").first()).toBeVisible();
  await expect(page.getByText(/1\s234,56\slei/).first()).toBeVisible();

  // One statement a quarter (ADR-113): the next quarter is offered.
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const cycle = page.getByRole("dialog", { name: "Statement of works" });
  await cycle.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Statement cycle saved").first()).toBeVisible();
  await expect(page.getByText(/[Oo]nce a [Qq]uarter/).first()).toBeVisible();

  // The contract's history shows its own changes and its units' (audit.read).
  await page.reload();
  const contractHistory = page.getByTestId("entity-history");
  await expect(contractHistory.getByText("Monthly fee set")).toBeVisible();
  await expect(contractHistory.getByText("Elevator added to the contract")).toBeVisible();
  await expect(contractHistory.getByText("Contract created")).toBeVisible();

  // The elevators list shows the fee to an admin.
  await page.getByRole("link", { name: "Elevators" }).first().click();
  await page.getByRole("searchbox").first().fill(street);
  await expect(page.getByText(contractNo).first()).toBeVisible();
  await expect(page.getByText(/1\s234,56\slei/).first()).toBeVisible();
});

test("the global search finds the client and its elevator", async ({ page }) => {
  await signIn(page, adminEmail);
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").fill(`Test ${stamp}`);
  await expect(
    dialog.getByRole("option", {
      name: new RegExp(`^[LEPTX][1-9]\\d{4}.*${clientName}`),
    }),
  ).toBeVisible();
  await dialog.getByRole("option", { name: new RegExp(`^${clientName}`) }).click();
  await expect(page.getByRole("heading", { name: clientName, level: 1 })).toBeVisible();
});

for (const theme of ["light", "dark"] as const) {
  test(`register screens pass axe (${theme})`, async ({ page, context }) => {
    await context.addInitScript((t) => localStorage.setItem("ui-theme", t), theme);
    await signIn(page, adminEmail);
    for (const url of ["/en/register/clients", "/en/register/elevators", clientUrl, contractUrl]) {
      await page.goto(url);
      await axe(page);
    }
  });
}
