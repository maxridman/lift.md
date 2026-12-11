import { expect, test } from "@playwright/test";

// Run against a production build (`pnpm build && pnpm start`) with E2E_PRODUCTION=1 (ADR-030).
test.skip(!process.env.E2E_PRODUCTION, "needs a production build");

test("the production build returns 404 for the UI preview", async ({ request }) => {
  for (const path of [
    "/ro/ui-preview",
    "/en/ui-preview/screens/finance",
    "/ru/ui-preview/screens/field-elevator",
  ]) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(404);
  }
});
