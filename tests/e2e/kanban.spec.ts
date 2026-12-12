import { expect, type Page, test } from "@playwright/test";

/*
 * KanbanBoard (M4 phase 3) in the /ui-preview showcase: a real keyboard drag
 * (jsdom can't measure layout), the Move menu and the rollback of a refused move.
 */
const column = (page: Page, id: string) => page.getByTestId(`kanban-column-${id}`);

/** dnd-kit's keyboard sensor listens for keys from the tick after pick-up; a person never notices. */
const afterPickUp = (page: Page) => page.waitForTimeout(100);

test.describe("kanban board", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/en/ui-preview");
    await page.waitForLoadState("networkidle");
    await page.locator("[data-slot=kanban-board]").scrollIntoViewIfNeeded();
  });

  test("moves a card to the next column with the keyboard and announces it", async ({ page }) => {
    const handle = page.getByRole("button", { name: "Drag Comanda motorului" });
    await handle.focus();
    await page.keyboard.press("Space");
    await expect(page.getByText("Picked up Comanda motorului.")).toBeAttached();
    await afterPickUp(page);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect(column(page, "procurement").getByText("Comanda motorului")).toBeVisible();
    await expect(column(page, "ordering").getByText("Comanda motorului")).toHaveCount(0);
  });

  test("Escape puts a picked-up card back", async ({ page }) => {
    const handle = page.getByRole("button", { name: "Drag Măsurarea puțului" });
    await handle.focus();
    await page.keyboard.press("Space");
    await expect(page.getByText("Picked up Măsurarea puțului.")).toBeAttached();
    await afterPickUp(page);
    await page.keyboard.press("ArrowRight");
    await expect(
      page.getByText(/^Măsurarea puțului is in Ordering, position \d\.$/),
    ).toBeAttached();
    await page.keyboard.press("Escape");
    await expect(column(page, "configuration").getByText("Măsurarea puțului")).toBeVisible();
    await expect(page.getByText("Moving Măsurarea puțului was cancelled.")).toBeAttached();
  });

  test("moves through the menu and rolls back a refused move", async ({ page }) => {
    await page.getByRole("button", { name: "Move Alegerea cabinei" }).click();
    await page.getByRole("menuitem", { name: "Move to Installation" }).click();
    await expect(column(page, "installation").getByText("Alegerea cabinei")).toBeVisible();

    await page.getByRole("button", { name: "Fail Next Move" }).click();
    await page.getByRole("button", { name: "Move Montarea ghidajelor" }).click();
    await page.getByRole("menuitem", { name: "Move to Ordering" }).click();
    await expect(column(page, "ordering").getByText("Montarea ghidajelor")).toBeVisible();
    // The demo refuses after a short pause; the card goes back.
    await expect(column(page, "installation").getByText("Montarea ghidajelor")).toBeVisible();
    await expect(column(page, "ordering").getByText("Montarea ghidajelor")).toHaveCount(0);
  });
});
