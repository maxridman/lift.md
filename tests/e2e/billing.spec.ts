import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedBillableContract } from "./support/register-db";

/**
 * M2 plan row 7: the accountant opens a month, generates the statements,
 * finds a client's statement in the review table and opens its lines; the
 * VAT rules page lists the seeded rules. Axe in light and dark.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `billing-${stamp}@lift.local`;
const MONTH = "2026-11";

async function axe(page: Page) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    // Colours are measured at rest: a toast fading in or out blends its text
    // with the page and reads as low contrast.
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

test("the accountant generates a month and reviews a statement", async ({ page }) => {
  test.setTimeout(90_000);
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Billing ${stamp}`));
  const tag = `BL${String(stamp).slice(-6)}`;
  const seeded = await seedBillableContract(email, tag, 150_000);
  await signIn(page, email);

  await page.goto("/en/billing/periods");
  await expect(page.getByRole("heading", { name: "Billing months" })).toBeVisible();
  await axe(page);

  await page.goto("/en/billing/settings/company");
  await expect(page.getByRole("heading", { name: "Company details" })).toBeVisible();
  await page.getByRole("button", { name: /company details/ }).click();
  const drawer = page.getByRole("dialog");
  await drawer.getByRole("textbox", { name: /Legal name/ }).fill("SRL Test Lift");
  await drawer.getByRole("textbox", { name: /^IDNO/ }).fill("1003600000001");
  await drawer.getByRole("textbox", { name: /Office address/ }).fill("mun. Chișinău, str. Test 1");
  await drawer.getByRole("textbox", { name: /Legal address/ }).fill("mun. Chișinău, str. Test 2");
  await drawer.getByRole("textbox", { name: /Signs statements/ }).fill("Test S.");
  await drawer.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Company details saved").first()).toBeVisible();
  await axe(page);

  await page.goto(`/en/billing/periods/${MONTH}`);
  await expect(page.getByRole("heading", { name: /Billing November 2026/ })).toBeVisible();
  await expect(page.getByRole("list", { name: "Before approval" })).toBeVisible();
  await page.getByRole("button", { name: /^Generate/ }).click();
  // PR #111: the toast and the outcome panel count what was created.
  await expect(page.getByText(/\d+ statements? created/).first()).toBeVisible();

  await page.getByRole("searchbox").fill(tag);
  const row = page.getByRole("row").filter({ hasText: seeded.clientName });
  await expect(row).toBeVisible();
  await expect(row.getByText("1 500,00")).toBeVisible();
  await axe(page);

  await page.getByRole("button", { name: /^Approve \d+ drafts?$/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Statements approved").first()).toBeVisible();
  await expect(row.getByText("Approved")).toBeVisible();

  await row.getByRole("link", { name: seeded.clientName }).click();
  await expect(
    page.getByRole("heading", { name: new RegExp(seeded.contractNumber) }),
  ).toBeVisible();
  await expect(page.getByText(seeded.internalCode).first()).toBeVisible();
  await expect(page.getByText("30 of 30").first()).toBeVisible();
  await expect(page.getByText(/SW-2026-\d{5}/).first()).toBeVisible();
  await expect(page.getByText("PDF is being prepared")).toBeVisible();
  await axe(page);

  // M2 phase 9: a correction starts a new draft version with a reason.
  await page.getByRole("button", { name: "Correct", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: /Reason/ }).fill("Fee agreed lower");
  await dialog.getByRole("button", { name: "Start correction" }).click();
  await expect(page.getByText("Correction draft created").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();

  // A manual line on the correction draft, with a reason.
  await page.getByRole("button", { name: "Add line" }).click();
  const manual = page.getByRole("dialog");
  await manual.getByRole("textbox", { name: /Description/ }).fill("Night call-out");
  await manual.getByRole("textbox", { name: /Unit price/ }).fill("250");
  await manual.getByRole("textbox", { name: /Reason/ }).fill("Client asked for it");
  await manual.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Line added").first()).toBeVisible();
  await expect(page.getByText("Night call-out").first()).toBeVisible();

  // ADR-104: another amount for this month, then back to the computed one.
  await page.getByRole("button", { name: `Change amount, ${seeded.internalCode}` }).click();
  const amount = page.getByRole("dialog");
  await amount.getByRole("textbox", { name: /New amount/ }).fill("1200");
  await amount.getByRole("textbox", { name: /Reason/ }).fill("Agreed for this month");
  await axe(page);
  await amount.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Amount changed").first()).toBeVisible();
  const back = page.getByRole("button", {
    name: `Back to the computed amount, ${seeded.internalCode}`,
  });
  await expect(page.getByText("1 200,00").first()).toBeVisible();
  await back.click();
  const reset = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await reset.getByRole("textbox").fill("Entered by mistake");
  await reset.getByRole("button", { name: "Use computed amount" }).click();
  await expect(page.getByText("Computed amount is back").first()).toBeVisible();
  await expect(back).toBeHidden();
  // The history card follows without a reload.
  await expect(page.getByTestId("entity-history").getByText("Entered by mistake")).toBeVisible();

  // The month can't close while a draft is open.
  await page.goto(`/en/billing/periods/${MONTH}`);
  await expect(page.getByRole("button", { name: "Close month" })).toBeDisabled();

  // M2 phase 10: issue the month's invoices; without an API user the XML route is offered.
  await page.getByRole("button", { name: /^Issue \d+ invoices?$/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Invoices issued").first()).toBeVisible();
  const invoices = page.getByRole("table", { name: "Invoices" });
  await expect(invoices.getByText(seeded.clientName)).toBeVisible();
  await expect(invoices.getByText("Approved").first()).toBeVisible();
  await axe(page);

  await page.goto("/en/billing/settings/efactura");
  await expect(page.getByRole("heading", { name: "e-Factura" })).toBeVisible();
  await page.getByRole("button", { name: /Connect account|Edit/ }).click();
  const efactura = page.getByRole("dialog");
  await expect(efactura.getByLabel(/Password/)).toHaveAttribute("type", "password");
  await efactura.getByRole("textbox", { name: /Service address/ }).fill("https://evil.example/x");
  await efactura.getByRole("button", { name: "Save" }).click();
  await expect(efactura.getByText("An https address on fisc.md or sfs.md")).toBeVisible();
  await axe(page);

  // M2 phase 11 (journey 5): record a partial payment, applied to the oldest statement.
  await page.goto("/en/billing/payments");
  await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();
  await page.getByRole("button", { name: "Record payment" }).click();
  const pay = page.getByRole("dialog", { name: "Record payment" });
  await pay.getByRole("combobox", { name: /Client/ }).click();
  await pay.getByRole("combobox", { name: /Client/ }).fill(seeded.clientName);
  await page
    .getByRole("option", { name: new RegExp(seeded.clientName) })
    .first()
    .click();
  await pay.getByRole("textbox", { name: /Amount/ }).fill("500,00");
  await pay.getByRole("textbox", { name: /Reference/ }).fill(`OP ${tag}`);
  await pay.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Payment recorded").first()).toBeVisible();
  await expect(page.getByText(`OP ${tag}`).first()).toBeVisible();
  await axe(page);

  await page.getByRole("link", { name: seeded.clientName }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Payment" })).toBeVisible();
  await expect(page.getByText(/500,00\slei/).first()).toBeVisible();
  await axe(page);

  await page.goto("/en/billing/receivables");
  await page.getByRole("searchbox").first().fill(seeded.clientName);
  await expect(page.getByText(seeded.clientName).first()).toBeVisible();
  await axe(page);
  await page.getByRole("link", { name: seeded.clientName }).first().click();
  await expect(page.getByRole("heading", { name: seeded.clientName })).toBeVisible();
  await expect(page.getByText(/Partly Paid|Overdue/).first()).toBeVisible();
  await axe(page);

  // Journey 8 in Russian: the receivables page reads in ru.
  await page.goto("/ru/billing/receivables");
  await expect(page.getByRole("heading", { name: "Задолженность" })).toBeVisible();
  await axe(page);

  await page.goto("/en/billing/settings/vat");
  await expect(page.getByRole("heading", { name: "VAT rules" })).toBeVisible();
  await expect(page.getByText("Residential").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "New VAT rule" })).toBeVisible();
  await axe(page);
});
