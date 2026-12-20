import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Projects > Projects: the list, one project's page (Tasks tab) and its
 * Permits tab. Marker numbers are the article's screen parts.
 */

const LIST = "/projects";

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A Card by its title. */
const card = ({ page }: ShotContext, title: string) =>
  page.locator('section[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });

/** Opens the first project of the list (the table on a desktop, the cards on a phone). */
async function openFirstProject(c: ShotContext): Promise<void> {
  await c.page
    .locator(`[aria-label="${c.label("projects.title")}"] a:visible`)
    .first()
    .click();
  await c.page.locator(`ol[aria-label="${c.label("projects.stagesLabel")}"]`).waitFor();
}

/** "Complete {stage}" (or "Complete Project" on the last stage): both start the same way. */
const completeButton = (c: ShotContext) => {
  const start = c.label("projects.completeStage").split("{stage}")[0] ?? "";
  return c.page.getByRole("button", { name: new RegExp(`^${escape(start.trim())}`) }).first();
};

export const projectsShots: readonly ShotDefinition[] = [
  {
    article: "projects",
    id: "list",
    path: () => LIST,
    markers: [
      { n: 1, find: ({ page }) => page.getByRole("tablist").first() },
      { n: 2, find: ({ page }) => page.locator('[data-slot="filter-bar"]').first() },
      {
        n: 3,
        find: (c) => c.page.getByRole("button", { name: c.label("projects.new"), exact: true }),
      },
      {
        n: 4,
        find: (c) =>
          c.page
            .getByRole("region", { name: c.label("projects.title"), exact: true })
            .locator("tbody tr")
            .first(),
      },
    ],
  },
  {
    article: "projects",
    id: "project",
    path: () => LIST,
    prepare: openFirstProject,
    markers: [
      {
        n: 5,
        find: (c) => c.page.getByRole("button", { name: c.label("projects.more"), exact: true }),
      },
      { n: 6, find: (c) => completeButton(c) },
      {
        n: 7,
        find: (c) => c.page.locator(`ol[aria-label="${c.label("projects.stagesLabel")}"]`),
      },
      { n: 8, find: (c) => card(c, c.label("projects.configuration.title")) },
      { n: 9, find: ({ page }) => page.getByRole("tablist").first() },
      {
        n: 10,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("projects.task.new"), exact: true }),
      },
      {
        n: 11,
        find: (c) =>
          c.page.getByRole("region", { name: c.label("projects.tasksBoard"), exact: true }),
      },
    ],
  },
  {
    article: "projects",
    id: "permits",
    path: () => LIST,
    prepare: async (c) => {
      await openFirstProject(c);
      // On a narrow phone the tab strip can sit under the sticky header: click it where it is,
      // then bring the page back to its left edge for the picture.
      await c.page
        .getByRole("tab", { name: c.label("projects.tabPermits") })
        .click({ force: true });
      await c.page.evaluate(() => window.scrollTo(0, window.scrollY));
      await c.page
        .getByRole("region", { name: c.label("projects.permits.board"), exact: true })
        .waitFor();
    },
    markers: [
      {
        n: 12,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("projects.permits.add"), exact: true }),
      },
      {
        n: 13,
        find: (c) =>
          c.page.getByRole("region", { name: c.label("projects.permits.board"), exact: true }),
      },
    ],
  },
];
