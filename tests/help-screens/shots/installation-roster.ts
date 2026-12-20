import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Installation > Installation Roster on this week. The demo seed has one
 * installer and may have no entries, so no marker depends on an entry.
 */
const PATH = "/projects/roster";

const assign = (c: ShotContext) =>
  c.page.getByRole("button", { name: c.label("roster.installation.assign"), exact: true });

export const installationRosterShots: readonly ShotDefinition[] = [
  {
    article: "installation-roster",
    id: "week",
    path: () => PATH,
    markers: [
      { n: 1, find: (c) => assign(c) },
      {
        n: 2,
        find: (c) =>
          c.page
            .getByRole("link", { name: c.label("roster.previousWeek"), exact: true })
            .locator("xpath=.."),
      },
      { n: 3, find: ({ page }) => page.getByRole("table").getByRole("rowheader").first() },
      { n: 4, find: ({ page }) => page.locator('th[aria-current="date"]').first() },
      { n: 5, find: ({ page }) => page.locator('[data-slot="roster-grid"] tbody td').first() },
    ],
  },
  {
    article: "installation-roster",
    id: "assign",
    path: () => PATH,
    prepare: async (c) => {
      await assign(c).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 6, find: ({ page }) => page.getByRole("dialog") }],
  },
];
