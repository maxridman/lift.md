import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";

import { freshFirstAdmin, setPasswordFromLink, signIn } from "./support/auth-db";

/**
 * The Tasks calendar (ADR-099, criteria 1 and 2): from the list to the
 * calendar, a meeting planned from the New Meeting form shows in the week,
 * opens in its drawer with my answer, and a task with a due day is dragged
 * to another day in the month. Rights, repeats, busy time and reminders are
 * covered by integration `tasks-calendar.test.ts`.
 */
test.skip(!process.env.E2E_AUTH, "needs a migrated database and the auth environment");

const stamp = Date.now();
const email = `calendar-${stamp}@lift.local`;
const meetingTitle = `Planning ${stamp}`;
const taskTitle = `Call the bank ${stamp}`;

async function axe(page: Page) {
  await page.waitForLoadState("networkidle");
  // A refresh swaps the page title for a moment.
  await expect(page).toHaveTitle(/\S/);
  // A button just pressed fades to its new colour; half-way it fails contrast.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      // The AI assistant button pulses without end (ADR-116).
      .every((a) => a.playState !== "running" || a.effect?.getTiming().iterations === Infinity),
  );
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(result.violations.map((v) => `${v.id}: ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
}

/** Today in Chisinau, and another day of the same month. */
function days() {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Chisinau" }).format(
    new Date(),
  );
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const other = d < last ? d + 1 : d - 1;
  return { today, other: `${today.slice(0, 8)}${String(other).padStart(2, "0")}` };
}

test("a meeting is planned on the calendar and a task is dragged to another day", async ({
  page,
}) => {
  const { today, other } = days();
  await setPasswordFromLink(page, await freshFirstAdmin(email, `Calendar ${stamp}`));
  await signIn(page, email);

  // A task with a due day, from the list.
  await page.goto("/en/tasks");
  await page.getByRole("button", { name: "New Task" }).click();
  const taskForm = page.getByRole("dialog");
  await taskForm.getByRole("textbox", { name: /^Task/ }).fill(taskTitle);
  await taskForm.getByRole("combobox", { name: /^Given To/ }).click();
  await page.getByRole("option", { name: `Calendar ${stamp}` }).click();
  const due = taskForm.getByRole("textbox", { name: /^Due/ });
  await due.fill(today.split("-").reverse().join("."));
  await due.press("Tab");
  await taskForm.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: taskTitle })).toBeVisible();

  // To the calendar: the week view, with the task on its day.
  await page.getByRole("link", { name: "Calendar" }).click();
  await expect(page).toHaveURL(/view=calendar/);
  const calendar = page.getByRole("region", { name: "Tasks and meetings calendar" });
  await expect(calendar.getByText(taskTitle)).toBeVisible();
  await axe(page);

  // A meeting from New Meeting: today 09:00 to 10:00 by default.
  await page.getByRole("button", { name: "New Meeting" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("textbox", { name: /^Title/ }).fill(meetingTitle);
  await form.getByRole("textbox", { name: /^Place/ }).fill("Office, room 2");
  await axe(page);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Meeting planned")).toBeVisible();
  await expect(calendar.getByText(meetingTitle)).toBeVisible();

  // Its drawer: I organise it, so I am going; the answer can change.
  await calendar.getByText(meetingTitle).click();
  const drawer = page.getByRole("dialog", { name: meetingTitle });
  await expect(drawer.getByText("Office, room 2")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Going", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await drawer.getByRole("button", { name: "Maybe" }).click();
  await expect(page.getByText("Answer saved")).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Maybe" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await axe(page);
  await page.keyboard.press("Escape");

  // The month: drag the task to another day; its due date follows.
  await calendar.getByRole("button", { name: "Month", exact: true }).click();
  await expect(page).toHaveURL(/cv=month/);
  const task = calendar.locator(".lift-calendar-movable", { hasText: taskTitle });
  await task.dragTo(calendar.locator(`[data-date="${other}"]`).first());
  await expect(page.getByText("Due date changed")).toBeVisible();
  await expect(
    calendar.locator(`[data-date="${other}"]`).first().getByText(taskTitle),
  ).toBeVisible();

  // The Agenda list reads the same items as text.
  await calendar.getByRole("button", { name: "Agenda", exact: true }).click();
  await expect(calendar.getByText(meetingTitle)).toBeVisible();
  await axe(page);
});
