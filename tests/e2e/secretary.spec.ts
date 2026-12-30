import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * The voice secretary (ADR-123) against the worker and a stand-in for the two
 * AI providers (support/ai-stand-in.ts): the call gets its line from the
 * worker, and stops where the browser would connect to the provider, which
 * this test never reaches. What is said is tested in
 * tests/integration/voice-gateway.test.ts. Runs with `pnpm test:guides`.
 */
test.skip(!process.env.E2E_GUIDES, "only through pnpm test:guides (the worker and the stand-in)");
test.use({
  permissions: ["microphone"],
  launchOptions: {
    args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
  },
});

const email = `secretary-${Date.now()}@lift.local`;
const panel = (page: Page) => page.getByTestId("call-panel");
const noViolations = async (page: Page, include: string) => {
  const axe = await new AxeBuilder({ page }).include(include).analyze();
  expect(axe.violations).toEqual([]);
};

test("sets her character and a person's format, and calls her", async ({ page }) => {
  test.setTimeout(120_000);
  // Nothing in this test may reach the provider.
  const outside: string[] = [];
  await page.route(/elevenlabs\.io/, (route) => {
    outside.push(new URL(route.request().url()).host);
    return route.abort();
  });
  await page.routeWebSocket(/elevenlabs\.io/, (ws) => {
    outside.push(new URL(ws.url()).host);
    return ws.close();
  });
  await setPasswordFromLink(page, await freshFirstAdmin(email, "Secretary Admin"));
  await signIn(page, email);

  await test.step("her name", async () => {
    await page.goto("/en/admin/secretary");
    await noViolations(page, "main");
    await page.getByRole("button", { name: "Change Character" }).click();
    await page.getByLabel("Name in English").fill("Maya");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Maya", { exact: true })).toBeVisible();
  });

  await test.step("how to address one person", async () => {
    await page
      .getByRole("button", { name: "Change the format for Secretary Admin" })
      .click();
    await page.getByLabel("How to address, in English").fill("Boss");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("“Boss”")).toBeVisible();
  });

  await test.step("the call gets its line, then loses it", async () => {
    await page.goto("/en/register/clients");
    await page.getByTestId("secretary-open").click();
    await expect(panel(page).getByText("Maya")).toBeVisible();
    await expect(panel(page).getByText("The connection was lost. Call again.")).toBeVisible({
      timeout: 60_000,
    });
    expect(outside.length).toBeGreaterThan(0);
    await noViolations(page, '[data-testid="call-panel"]');
  });

  await test.step("closing the window gives the button back", async () => {
    await panel(page).getByRole("button", { name: "Close" }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByTestId("secretary-open")).toBeFocused();
  });
});
