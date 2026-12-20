import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.E2E_PORT ?? 3100);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;

/**
 * E2E, accessibility and visual tests run against a preview build
 * (`pnpm build:preview`), so the /ui-preview screens exist (ADR-030).
 */
export default defineConfig({
  testDir: "./tests",
  testMatch: ["e2e/**/*.spec.ts", "visual/**/*.spec.ts"],
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL,
    trace: "off",
    timezoneId: "Europe/Chisinau",
    // Local sandboxes may ship a different Chromium build than this Playwright expects.
    launchOptions: process.env.PW_CHROMIUM_PATH
      ? { executablePath: process.env.PW_CHROMIUM_PATH }
      : {},
  },
  expect: {
    toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled" },
  },
  projects: [
    {
      name: "e2e-desktop",
      testMatch: "e2e/**/*.spec.ts",
      testIgnore: "e2e/**/*.mobile.spec.ts",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "e2e-mobile",
      testMatch: "e2e/**/*.mobile.spec.ts",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
    {
      // `pnpm help:screens` (ADR-100): help article screenshots, not a test.
      name: "help-screens",
      testMatch: "help-screens/**/*.screens.ts",
    },
    {
      name: "visual",
      testMatch: "visual/**/*.spec.ts",
      use: { ...devices["Desktop Chrome"], deviceScaleFactor: 1 },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `pnpm start -p ${port}`,
        url: `${baseURL}/ro`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          ENABLE_UI_PREVIEW: "1",
          // CI runs the app as the least-privilege app login (Phase 5); specs keep DATABASE_URL.
          DATABASE_URL:
            process.env.E2E_APP_DATABASE_URL ??
            process.env.DATABASE_URL ??
            "postgres://lift:lift@localhost:5432/lift",
        },
      },
});
