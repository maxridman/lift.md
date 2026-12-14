import { expect, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedServicedElevator } from "./support/register-db";

/**
 * Plan row 11 on the desktop: the elevator page shows its sticker, and the
 * label sheet downloads as a PDF rendered by Gotenberg (GOTENBERG_URL).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database, Gotenberg and the auth environment");

const stamp = Date.now();
const email = `qr-desk-${stamp}@lift.local`;

test("the elevator page shows its sticker and prints the label sheet", async ({ page }) => {
  await setPasswordFromLink(page, await freshFirstAdmin(email, `QR Desk ${stamp}`));
  const { elevatorId, token } = await seedServicedElevator(email, `QD${String(stamp).slice(-6)}`);
  await signIn(page, email);
  await page.goto(`/en/register/elevators/${elevatorId}`);
  await expect(page.getByRole("heading", { name: "QR sticker" })).toBeVisible();
  await expect(page.getByText(`/e/${token}`)).toBeVisible();
  await expect(page.getByText("Not printed yet")).toBeVisible();

  // The print button posts a form; the browser saves the PDF.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Print as PDF File" }).click();
  const file = await (await download).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of file) chunks.push(chunk as Buffer);
  expect(Buffer.concat(chunks).subarray(0, 5).toString()).toBe("%PDF-");
  // A post from another site is refused (it would mark stickers printed).
  const forged = await page.request.post("/api/v1/qr-labels.pdf", {
    form: { elevatorId },
    headers: { origin: "https://evil.example" },
  });
  expect(forged.status()).toBe(403);
  await page.reload();
  await expect(page.getByText("Not printed yet")).toHaveCount(0);
});
