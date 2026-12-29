import AxeBuilder from "@axe-core/playwright";
import { type Browser, expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, setRole, signIn } from "./support/auth-db";
import { seedBillableContract } from "./support/register-db";

/**
 * ADR-114: accounting corrects a draft act in the grid (price, stopped days,
 * contract number), sends it, and the Head of Servicing approves it; only then
 * does the act change. Each side works with its own role's rights.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

test.use({ actionTimeout: 8_000 });
const stamp = Date.now();
const accountant = `acts-acc-${stamp}@lift.local`;
const head = `acts-head-${stamp}@lift.local`;
const MONTH = "2026-11";

async function axe(page: Page) {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForFunction(() =>
      document
        .getAnimations()
        // The AI assistant button pulses without end (ADR-116).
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

async function signedIn(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Acts ${email.slice(5, 9)}`));
  return page;
}

test("accounting edits an act and the Head of Servicing approves it", async ({ browser }) => {
  test.setTimeout(120_000);
  const tag = `AE${String(stamp).slice(-6)}`;
  const acc = await signedIn(browser, accountant);
  const seeded = await seedBillableContract(accountant, tag, 150_000);
  await signIn(acc, accountant);
  await acc.goto(`/en/billing/periods/${MONTH}`);
  await acc.getByRole("button", { name: /^(Generate|Regenerate)/ }).click();
  await expect(acc.getByText(/\d+ statements? (created|updated|unchanged)/).first()).toBeVisible();
  await setRole(accountant, "accounting");

  await acc.goto(`/en/billing/acts?month=${MONTH}`);
  await expect(acc.getByRole("heading", { name: "Edit Statements" })).toBeVisible();
  await acc.getByRole("searchbox", { name: /Client, contract/ }).fill(tag);
  // One even line for an act without edits, also on a small laptop, with every type in full.
  await acc.setViewportSize({ width: 1280, height: 800 });
  const line = acc.locator('[data-guide="act-edits.act"] > div').first();
  expect((await line.boundingBox())!.height).toBeLessThan(56);
  await acc.goto(`/ru/billing/acts?month=${MONTH}&q=${tag}`);
  const type = line.getByRole("combobox");
  await expect(type).toBeVisible();
  const cut = (el: Element) =>
    [el, ...el.querySelectorAll("span")].some((e) => e.scrollWidth > e.clientWidth + 1);
  expect(await type.evaluate(cut)).toBe(false);
  await acc.goto(`/en/billing/acts?month=${MONTH}&q=${tag}`);
  await acc
    .getByRole("button", { name: `Show the elevators of statement ${seeded.contractNumber}` })
    .click();

  // Typed like a spreadsheet: the old value stays under the new one, and it saves by itself.
  const price = acc.getByRole("textbox", { name: `Price for elevator ${seeded.internalCode}` });
  await price.fill("2100");
  await price.press("Enter");
  await expect(acc.getByText("was 1 500,00").first()).toBeVisible();
  await acc
    .getByRole("button", { name: `stopped days of elevator ${seeded.internalCode}` })
    .click();
  await acc.getByRole("textbox", { name: "Days" }).fill("12-16");
  await acc.getByRole("textbox", { name: "Days" }).press("Enter");
  await acc.keyboard.press("Escape");
  const number = acc.getByRole("textbox", { name: /^Contract number/ });
  await number.fill(`${tag}/B-2`);
  await number.press("Enter");
  // 2 100 less 5 of November's 30 days.
  await expect(acc.getByRole("textbox", { name: /^Statement amount/ })).toHaveValue(/^1\s750,00$/);
  await expect(acc.getByText("3 edits")).toBeVisible();
  await axe(acc);
  await acc.getByRole("button", { name: "Send for approval (1)" }).click();
  await expect(acc.getByText("1 statement sent for approval").first()).toBeVisible();
  await expect(acc.getByText("Waiting For Approval")).toBeVisible();

  const boss = await signedIn(browser, head);
  await setRole(head, "servicing");
  await signIn(boss, head);
  await boss.goto("/en/servicing/act-edits");
  await boss.getByRole("searchbox", { name: /Client, contract/ }).fill(tag);
  await expect(boss.getByText(seeded.clientName)).toBeVisible();
  await expect(boss.getByText("2 100,00, from this month on")).toBeVisible();
  await expect(boss.getByText("12–16 · Breakdown")).toBeVisible();
  await axe(boss);
  // One edit left out: the total is counted again and a reason is asked for.
  await boss.getByRole("checkbox", { name: "Approve: Contract number" }).click();
  await boss.getByRole("button", { name: "Approve ticked edits" }).click();
  const why = boss.getByRole("dialog").or(boss.getByRole("alertdialog"));
  await why.getByRole("textbox").fill("The number is right already");
  await why.getByRole("button", { name: "Approve ticked edits" }).click();
  await expect(boss.getByText("1 statement changed").first()).toBeVisible();

  await acc.goto(`/en/billing/acts?month=${MONTH}&q=${tag}`);
  await expect(acc.getByText("The number is right already")).toBeVisible();
  await expect(price).toHaveValue(/^2\s100,00$/);
  await acc.getByRole("button", { name: "Leave statement as it is" }).click();
  await expect(acc.getByRole("checkbox", { name: /is checked/ })).toBeChecked();

  // An elevator whose building the register lacks: its address is typed right there.
  await acc.getByRole("button", { name: "Add elevator" }).click();
  const adding = acc.getByRole("dialog");
  await adding.getByRole("tab", { name: "New elevator" }).click();
  await adding.getByRole("combobox", { name: /^Building/ }).click();
  await acc.getByRole("option", { name: "New building" }).click();
  await adding.getByRole("textbox", { name: /^Address/ }).fill(`str. Nouă 7 ${tag}`);
  await adding.getByRole("textbox", { name: /^Price a month/ }).fill("500");
  await axe(acc);
  await adding.getByRole("button", { name: "Add", exact: true }).click();
  await expect(acc.getByText(`str. Nouă 7 ${tag}, Chișinău`)).toBeVisible();
  await acc.getByRole("button", { name: "Undo all" }).click();

  // Its bin stands right above those of its elevators.
  const bin = acc.getByRole("button", { name: /^Delete statement/ });
  const unitBin = acc.getByRole("button", { name: /^Take elevator/ });
  expect((await bin.boundingBox())!.x).toBe((await unitBin.boundingBox())!.x);

  // An act nobody needs: deleted with a reason, gone only once approved.
  await bin.click();
  const ask = acc.getByRole("dialog").or(acc.getByRole("alertdialog"));
  await ask.getByRole("textbox").fill("Made twice by mistake");
  await ask.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(acc.getByText("Delete Statement", { exact: true })).toBeVisible();
  await axe(acc);
  await acc.getByRole("button", { name: "Send for approval (1)" }).click();
  await expect(acc.getByText("Waiting For Approval")).toBeVisible();
  await boss.goto("/en/servicing/act-edits");
  await boss.getByRole("searchbox", { name: /Client, contract/ }).fill(tag);
  await expect(boss.getByText("Delete statement. Reason: Made twice by mistake")).toBeVisible();
  await boss.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(boss.getByText("1 statement changed").first()).toBeVisible();
  await acc.goto(`/en/billing/acts?month=${MONTH}&q=${tag}`);
  await expect(acc.getByText(seeded.clientName)).toBeHidden();

  // A billed contract no longer changes by hand.
  await acc.goto(`/en/register/contracts/${seeded.contractId}`);
  await expect(acc.getByRole("link", { name: "Edit on the statements" })).toBeVisible();
  await expect(acc.getByRole("button", { name: "Set fee" })).toBeHidden();
});
