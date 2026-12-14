import { expect, test } from "@playwright/test";
import { asRole } from "./helpers";

test.describe("preview shell (M0 journeys, TESTING.md section 5)", () => {
  test("switching language keeps the page, the table state and the formats", async ({ page }) => {
    await page.goto("/en/ui-preview/screens/elevators?sort=-code");
    await expect(page.getByRole("heading", { level: 1, name: "Elevators" })).toBeVisible();
    await page.getByRole("button", { name: /user menu$/ }).click();
    await page.getByRole("menuitem", { name: /^Language/ }).click();
    await page.getByRole("menuitemradio", { name: "Română" }).click();
    await expect(page).toHaveURL(/\/ro\/ui-preview\/screens\/elevators\?sort=-code$/);
    await expect(page.getByRole("heading", { level: 1, name: "Ascensoare" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: /Cod/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    // Money keeps the Moldovan format in every locale: NBSP grouping, comma decimals.
    await expect(
      page
        .getByRole("table")
        .getByText(/^\d{1,3}( \d{3})*,\d{2} lei$/)
        .first(),
    ).toBeVisible();
  });

  test("theme and collapsed sidebar survive a reload", async ({ page }) => {
    await page.goto("/en/ui-preview/screens/dashboard");
    await page.getByRole("button", { name: /user menu$/ }).click();
    await page.getByRole("menuitem", { name: /^Theme/ }).click();
    await page.getByRole("menuitemradio", { name: "Dark" }).click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    // Escape closes the submenu, then the menu.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.getByRole("button", { name: "Collapse sidebar" }).click();
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await expect(page.getByRole("button", { name: "Expand sidebar" })).toBeVisible();
  });

  test("the role switcher changes navigation and page actions", async ({
    page,
    context,
    baseURL,
  }) => {
    await asRole(context, "accounting", baseURL!);
    await page.goto("/en/ui-preview/screens/elevators/el-0004");
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    // Only one section is open at a time: the page's own (Register) at first.
    await nav.getByRole("button", { name: "Operations", exact: true }).click();
    await expect(nav.getByRole("link", { name: "Finance" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit" })).toHaveCount(0);

    await page.getByRole("combobox", { name: "View as role" }).click();
    await page.getByRole("option", { name: "Head Of Servicing" }).click();
    await expect(nav.getByRole("link", { name: "Finance" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Edit" })).toBeVisible();
  });

  test("DataTable sort and search round-trip through the URL", async ({ page }) => {
    await page.goto("/en/ui-preview/screens/clients");
    const table = page.getByRole("table");
    await table.getByRole("button", { name: /City/ }).click();
    await expect(page).toHaveURL(/sort=city/);
    await page.getByRole("searchbox").first().fill("1009324134951");
    await expect(page).toHaveURL(/q=1009324134951/);
    await expect(table.getByRole("row")).toHaveCount(2); // header + ASCP „Viteazul 14”

    await page.reload();
    await expect(page.getByRole("searchbox").first()).toHaveValue("1009324134951");
    await expect(table.getByRole("columnheader", { name: /City/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );
    await expect(table.getByRole("row")).toHaveCount(2);
  });

  test("a quick edit in a drawer warns about unsaved changes", async ({
    page,
    context,
    baseURL,
  }) => {
    await asRole(context, "servicing", baseURL!);
    await page.goto("/en/ui-preview/screens/elevators/el-0004");
    await page.getByRole("button", { name: "Edit" }).click();
    const drawer = page.getByRole("dialog");
    await drawer.getByLabel("Model").fill("Changed model");

    const messages: string[] = [];
    page.once("dialog", (d) => {
      messages.push(d.message());
      void d.dismiss();
    });
    await page.keyboard.press("Escape");
    await expect.poll(() => messages).toEqual(["You have unsaved changes. Leave this page?"]);
    await expect(drawer).toBeVisible();
  });
});
