import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";
import { seedProjectSite } from "./support/register-db";

/**
 * M4 phase 4 exit check: a manager opens a project on a client's building,
 * adds a task and gives it to a person, who finds it in My Tasks, moves it
 * to the next stage from the keyboard menu, comments and finishes it; the
 * history tells the story, and the Romanian screens read the same.
 * Needs the auth environment (E2E_AUTH=1).
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");
test.describe.configure({ mode: "serial" });

const stamp = Date.now();
const email = `projects-${stamp}@lift.local`;
const name = `Proiecte ${stamp}`;
const taskTitle = `Order the cabin ${stamp}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

test("a project runs from a new task to a finished one", async ({ page }) => {
  // The first admin is a Global Admin: manages projects and works on tasks.
  await setPasswordFromLink(page, await freshFirstAdmin(email, name));
  await signIn(page, email);
  const { clientName } = await seedProjectSite(email, String(stamp));

  await page.goto("/en/projects");
  await expect(page.getByRole("heading", { level: 1, name: "Projects" })).toBeVisible();
  await page.getByRole("button", { name: "New Project" }).click();
  const create = page.getByRole("dialog", { name: "New Project" });
  await create.getByRole("textbox", { name: /^Title/ }).fill(`Lift ${stamp}`);
  await create.getByRole("combobox", { name: /Site/ }).click();
  await create.getByRole("combobox", { name: /Site/ }).fill(clientName);
  await page
    .getByRole("option", { name: new RegExp(clientName) })
    .first()
    .click();
  await create.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/en\/projects\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("heading", { level: 1, name: `Lift ${stamp}` })).toBeVisible();
  await expect(page.getByText(/Stage: Configuration/).first()).toBeVisible();
  await axe(page);

  await page.getByRole("button", { name: "New Task" }).click();
  const newTask = page.getByRole("dialog", { name: "New Task" });
  await newTask.getByRole("textbox", { name: /^Task/ }).fill(taskTitle);
  await newTask.getByRole("combobox", { name: /Assignee/ }).click();
  await newTask.getByRole("combobox", { name: /Assignee/ }).fill(name);
  await page.getByRole("option", { name }).first().click();
  await newTask.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Task added.").first()).toBeVisible();
  const board = page.locator("[data-slot=kanban-board]");
  await expect(board.getByRole("link", { name: taskTitle })).toBeVisible();

  // Projects > My Tasks is Overview > Tasks filtered to project tasks; it opens on its project.
  await page.goto("/en/projects/tasks");
  await expect(page).toHaveURL(/\/en\/tasks\?f\.source=project/);
  await page.getByRole("link", { name: taskTitle }).first().click();
  const drawer = page.getByRole("dialog", { name: taskTitle });
  await expect(drawer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  // Keyboard path: the card's menu moves it to the next stage.
  await board.getByRole("button", { name: `Move ${taskTitle}` }).click();
  await page.getByRole("menuitem", { name: "Move to Ordering" }).click();
  await expect(page.getByText("Task moved.").first()).toBeVisible();
  await expect(
    board.getByRole("group", { name: /Ordering/ }).getByRole("link", { name: taskTitle }),
  ).toBeVisible();

  await board.getByRole("link", { name: taskTitle }).click();
  await expect(drawer).toBeVisible();
  await drawer.getByLabel("New comment").fill("Asked the factory for dates");
  await drawer.getByRole("button", { name: "Send" }).click();
  await expect(drawer.getByText("Asked the factory for dates")).toBeVisible();
  await drawer.getByRole("button", { name: "Mark Done" }).click();
  await expect(drawer.getByRole("button", { name: "Reopen" })).toBeVisible();
  await axe(page);
  await page.keyboard.press("Escape");

  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByText(`Added task “${taskTitle}”`)).toBeVisible();
  await expect(page.getByText(`Moved task “${taskTitle}” to Ordering`)).toBeVisible();
  await expect(page.getByText(`Commented on “${taskTitle}”`)).toBeVisible();

  // Configuration steps and the Permits board (CRM revision 2 PR B, ADR-080).
  await expect(page.getByText("Shaft Construction")).toBeVisible();
  await page.getByRole("tab", { name: /Permits/ }).click();
  const permits = page.locator("[data-slot=kanban-board]");
  await permits.getByRole("button", { name: "Move CTSiC" }).click();
  await page.getByRole("menuitem", { name: "Move to Submitted" }).click();
  await expect(page.getByText("Permit moved").first()).toBeVisible();
  await expect(
    permits.getByRole("group", { name: /Submitted/ }).getByText("CTSiC", { exact: true }),
  ).toBeVisible();
  await axe(page);

  // Finished tasks leave the project tasks in Overview > Tasks.
  await page.goto("/en/tasks?f.source=project");
  await expect(page.getByRole("link", { name: taskTitle })).toHaveCount(0);
  await axe(page);

  await page.goto("/ro/projects?view=board");
  await expect(page.getByRole("heading", { level: 1, name: "Proiecte" })).toBeVisible();
  await expect(page.getByRole("group", { name: /Configurare/ })).toBeVisible();
  await expect(page.getByText(`Lift ${stamp}`).first()).toBeVisible();
  await axe(page);
});
