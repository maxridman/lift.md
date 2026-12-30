import type { Page } from "@playwright/test";

type Section = "register" | "servicing" | "finance" | "administration";

/** Unfolds sections of the permission list on the open user or role page. */
export async function openSections(page: Page, ...sections: Section[]): Promise<void> {
  for (const id of sections) {
    await page.locator(`[data-permission-section="${id}"] button[aria-expanded="false"]`).click();
  }
}

/** Unfolds the user page's Permissions card, then the named sections. */
export async function openPermissions(page: Page, ...sections: Section[]): Promise<void> {
  await page.locator('summary[data-guide="users.permissions"]').click();
  await openSections(page, ...sections);
}
