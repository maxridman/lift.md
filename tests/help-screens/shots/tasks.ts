import type { ShotDefinition } from "../shots";

/**
 * Everyone's tasks (the Global Admin holds tasks.manage). The demo seed may
 * hold no general tasks, so no marker depends on a task row.
 */
const ALL = "/tasks?side=all";
/** The calendar, a week on a desktop (a phone opens the Agenda). */
const CALENDAR = "/tasks?view=calendar&cv=week";

export const tasksShots: readonly ShotDefinition[] = [
  {
    article: "tasks",
    id: "list",
    path: () => ALL,
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("button", { name: c.label("tasks.new"), exact: true }),
      },
      { n: 2, find: ({ page }) => page.getByRole("tablist").first() },
      {
        n: 3,
        find: (c) => c.page.locator(`input[aria-label="${c.label("tasks.search")}"]`).first(),
      },
      {
        n: 4,
        find: (c) =>
          c.page
            .locator('[data-slot="filter-bar"]')
            .getByRole("button", { name: c.label("tasks.status"), exact: true }),
      },
      { n: 5, find: ({ page }) => page.locator('[data-slot="data-table"]').first() },
      { n: 7, find: ({ page }) => page.locator('[data-guide="tasks.calendar"]') },
    ],
  },
  {
    article: "tasks",
    id: "new",
    path: () => ALL,
    prepare: async (c) => {
      await c.page.getByRole("button", { name: c.label("tasks.new"), exact: true }).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 6, find: ({ page }) => page.getByRole("dialog") }],
  },
  {
    article: "tasks",
    id: "calendar",
    path: () => CALENDAR,
    prepare: async ({ page }) => {
      await page.locator(".lift-calendar").waitFor();
    },
    markers: [
      {
        n: 8,
        find: (c) => c.page.getByRole("group", { name: c.label("ui.calendar.views"), exact: true }),
      },
      {
        n: 9,
        find: (c) =>
          c.page.getByRole("combobox", { name: c.label("tasks.calendar.whose"), exact: true }),
      },
      { n: 10, find: ({ page }) => page.locator('[data-guide="tasks.newMeeting"]') },
    ],
  },
  {
    article: "tasks",
    id: "meeting",
    path: () => CALENDAR,
    prepare: async ({ page }) => {
      await page.locator('[data-guide="tasks.newMeeting"]').click();
      await page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 11, find: ({ page }) => page.getByRole("dialog") }],
  },
];
