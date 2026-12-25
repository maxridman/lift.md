import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * Improvement requests (ADR-100, criterion 6): a request sent from a
 * window's Help tab carries that window, and the Global Admin moves it
 * to Planned from Administration > Improvement Requests. "Report an Error"
 * opens the same form as an error report, which must say what happened.
 * Support and the author's notices are covered by integration
 * `suggestions.test.ts`.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `suggestions-${stamp}@lift.local`;
const title = `Show the client phone ${stamp}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("a request from a Help tab reaches the Global Admin's plan", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Suggestions ${stamp}`));
  await signIn(page, email);

  await page.goto("/en/servicing/board?help=1");
  await page.getByTestId("help-suggest").click();
  await expect(page).toHaveURL(/\/en\/suggestions\?new=1/);

  const form = page.getByRole("dialog");
  await expect(form.getByRole("textbox", { name: /^Window or module/ })).toHaveValue(
    "Elevator Board",
  );
  await form.getByRole("textbox", { name: /^Short title/ }).fill(title);
  await form.getByRole("textbox", { name: /^How it works now/ }).fill("I phone the office.");
  await form.getByRole("textbox", { name: /^How you see it/ }).fill("Show the phone on the card.");
  await axe(page);
  await form.getByRole("button", { name: "Send" }).click();

  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(
    page.getByRole("main").getByRole("link", { name: "Elevator Board", exact: true }),
  ).toHaveAttribute("href", /\/en\/servicing\/board$/);
  await axe(page);

  await page.goto("/en/admin/suggestions");
  await expect(page.getByRole("heading", { level: 1, name: "Improvement Requests" })).toBeVisible();
  await page.getByRole("link", { name: title }).click();

  await page.getByRole("button", { name: "Change Status" }).click();
  const status = page.getByRole("dialog");
  await status.getByLabel(/^Status/).click();
  await page.getByRole("option", { name: "Planned" }).click();
  await status.getByRole("textbox", { name: /^Version/ }).fill("2026.12.27");
  await status.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Status saved").first()).toBeVisible();
  await expect(page.getByText("2026.12.27")).toBeVisible();

  await page.goto("/en/admin/suggestions?side=planned");
  await expect(page.getByRole("link", { name: title })).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy as Task List" })).toBeVisible();
  await axe(page);

  await page.goto("/en/servicing/board?help=1");
  await page.getByTestId("help-report-bug").click();
  await expect(page).toHaveURL(/\/en\/suggestions\?new=1.*kind=bug/);
  const bug = page.getByRole("dialog");
  await bug.getByRole("textbox", { name: /^Short title/ }).fill(`Board total is 0 ${stamp}`);
  await bug.getByRole("textbox", { name: /^What should have happened/ }).fill("The real total.");
  await bug.getByRole("button", { name: "Send" }).click();
  // "What happened" is required for an error report.
  await expect(bug.getByRole("textbox", { name: /^What happened/ })).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await bug.getByRole("textbox", { name: /^What happened/ }).fill("The month total shows 0.");
  await bug.getByRole("textbox", { name: /^Steps to repeat it/ }).fill("Open the board.");
  await axe(page);
  await bug.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: `Board total is 0 ${stamp}` }),
  ).toBeVisible();
  await expect(page.getByRole("main").getByText("Error", { exact: true })).toBeVisible();
  await expect(page.getByText("The month total shows 0.")).toBeVisible();
});
