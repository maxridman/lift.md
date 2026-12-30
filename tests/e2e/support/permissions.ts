import type { Page } from "@playwright/test";

/** Unfolds the user page's Permissions card and the named groups (`billing`, `payroll`, …). */
export async function openPermissions(page: Page, ...groups: string[]): Promise<void> {
  await page.locator('summary[data-guide="users.permissions"]').click();
  for (const group of groups) {
    await page.locator(`[data-permission-group="${group}"] button[aria-expanded="false"]`).click();
  }
}
