import type { ShotDefinition } from "../shots";

/**
 * Projects > My Tasks redirects to Tasks filtered to From: Project. The demo
 * seed may give the Global Admin no project task, so no marker needs a row.
 */
export const projectTasksShots: readonly ShotDefinition[] = [
  {
    article: "project-tasks",
    id: "list",
    path: () => "/projects/tasks",
    markers: [
      { n: 1, find: ({ page }) => page.getByRole("tablist").first() },
      {
        n: 2,
        find: (c) => c.page.locator(`input[aria-label="${c.label("tasks.search")}"]`).first(),
      },
      {
        n: 3,
        find: (c) => c.page.locator(`ul[aria-label="${c.label("ui.filters.active")}"]`).first(),
      },
      { n: 4, find: ({ page }) => page.locator('[data-slot="data-table"]').first() },
    ],
  },
];
