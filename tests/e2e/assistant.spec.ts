import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * The CRM assistant's panel (ADR-105 steps 2 to 4) against the worker and a
 * stand-in for the two AI providers (support/ai-stand-in.ts): a typed and a
 * spoken question, the answer aloud, and Show Me. Runs with `pnpm test:guides`.
 */
test.skip(!process.env.E2E_GUIDES, "only through pnpm test:guides (the worker and the stand-in)");
const FAKE_MICROPHONE = ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"];
test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: FAKE_MICROPHONE,
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  },
});

const email = `assistant-${Date.now()}@lift.local`;
const panel = (page: Page) => page.getByTestId("assistant-panel");
const ask = async (page: Page, question: string) => {
  await panel(page).getByRole("textbox").fill(question);
  await panel(page).getByRole("button", { name: "Send" }).click();
};

test("asks in writing and aloud, listens, and is shown the way", async ({ page }) => {
  test.setTimeout(90_000);
  await setPasswordFromLink(page, await freshFirstAdmin(email, "Assistant Admin"));
  await signIn(page, email);
  await page.goto("/en/register/clients");

  await test.step("a typed question, answered from the Help", async () => {
    await page.getByTestId("assistant-open").click();
    await ask(page, "How do I confirm a stop?");
    await expect(panel(page).getByText("Press Confirm on the stop.")).toBeVisible({
      timeout: 20_000,
    });
    await expect(panel(page).getByRole("list", { name: "Help articles" })).toBeVisible();
    const axe = await new AxeBuilder({ page }).include('[data-testid="assistant-panel"]').analyze();
    expect(axe.violations).toEqual([]);
  });

  await test.step("a question the Help doesn't cover", async () => {
    await ask(page, "How do I steer a submarine?");
    await expect(panel(page).getByTestId("assistant-suggest")).toBeVisible({ timeout: 20_000 });
  });

  await test.step("a spoken question with a spoken answer", async () => {
    await panel(page).getByRole("button", { name: "New conversation" }).click();
    await panel(page).getByRole("switch").click();
    await panel(page).getByRole("button", { name: "Speak" }).click();
    await expect(panel(page).getByText(/Recording 0:0[1-9]/)).toBeVisible();
    await panel(page).getByRole("button", { name: "Send" }).first().click();
    await expect(panel(page).getByText("How do I confirm a stop?")).toBeVisible({
      timeout: 20_000,
    });
    await expect(panel(page).getByLabel("The answer read aloud")).toBeVisible({ timeout: 20_000 });
  });

  await test.step("the conversation is still there on another page", async () => {
    await page.goto("/en/tasks");
    await page.getByTestId("assistant-open").click();
    await expect(panel(page).getByText("How do I confirm a stop?")).toBeVisible();
  });

  await test.step("Show Me closes the panel and starts the guide", async () => {
    await panel(page).getByTestId("assistant-show").click();
    await expect(page.getByTestId("guide-bubble")).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
  });

  await test.step("the cost page counts it", async () => {
    await page.goto("/en/admin/assistant");
    await expect(page.getByRole("cell", { name: "Voice question to text" })).toBeVisible();
    await expect(page.getByRole("cell", { name: "Reading aloud" })).toBeVisible();
  });
});
