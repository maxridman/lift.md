import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * News (ADR-100, criteria 8 and 9): a publisher writes Important news, it
 * shows on Home, and the reader confirms it. The CRM version note links to
 * its help. Proposals, declines, notices and the What's new dialog are
 * covered by integration `news.test.ts`.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `news-${stamp}@lift.local`;
const title = `Office closed on Friday ${stamp}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("a publisher posts Important news, it shows on Home and is confirmed as read", async ({
  page,
}) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `News ${stamp}`));
  await signIn(page, email);

  await page.goto("/en/news");
  await expect(page.getByRole("heading", { level: 1, name: "News" })).toBeVisible();
  // Every CRM update keeps its own item, so earlier updates stay in the feed.
  await expect(page.getByRole("link", { name: /^Version 2026\.12\.20\.1\b/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Version 2026\.12\.20\.2\b/ })).toBeVisible();
  await axe(page);

  await page.getByRole("button", { name: "New News Item" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel(/^Kind/).click();
  await page.getByRole("option", { name: /^Important/ }).click();
  await expect(page.getByRole("listbox")).toBeHidden();
  await form.getByRole("textbox", { name: /^Title \(English\)/ }).fill(title);
  await form
    .getByRole("textbox", { name: /^Text \(English\)/ })
    .fill("The office is closed on Friday. Urgent calls go to the duty technician.");
  await axe(page);
  await form.getByRole("button", { name: "Save" }).click();

  await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
  await expect(page.getByTestId("news-body")).toContainText("duty technician");
  await page.getByRole("button", { name: "I Have Read It" }).click();
  await expect(page.getByText("You have read it")).toBeVisible();
  await axe(page);

  await page.goto("/en");
  const card = page.getByTestId("news-card");
  await expect(card.getByRole("link", { name: title })).toBeVisible();

  await page.goto("/en/news/version/2026.12.20.1");
  await expect(page.getByRole("link", { name: /How to use: News/ })).toHaveAttribute(
    "href",
    /\/en\/help\/news$/,
  );
  await axe(page);
});
