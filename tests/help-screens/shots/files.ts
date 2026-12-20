import type { ShotContext, ShotDefinition } from "../shots";

/**
 * My Files and Shared Files. The demo seed holds no folders or files, so the
 * list marker falls back to the empty state; no marker needs a row.
 */
const list = (c: ShotContext) =>
  c.page
    .locator(`ul[aria-label="${c.label("files.contents")}"]`)
    .or(c.page.locator('[data-slot="empty-state"]'))
    .first();

const button = (c: ShotContext, key: string) =>
  c.page.getByRole("button", { name: c.label(key), exact: true }).first();

export const filesShots: readonly ShotDefinition[] = [
  {
    article: "files",
    id: "my",
    path: () => "/files/my",
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("heading", { level: 1, name: c.label("nav.myFiles") }),
      },
      { n: 2, find: (c) => button(c, "files.newFolder") },
      { n: 3, find: (c) => button(c, "files.upload") },
      { n: 4, find: list },
    ],
  },
  {
    article: "files",
    id: "upload",
    path: () => "/files/my",
    prepare: async (c) => {
      await button(c, "files.upload").click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 5, find: ({ page }) => page.getByRole("dialog") }],
  },
  {
    article: "files",
    id: "shared",
    path: () => "/files/shared",
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("heading", { level: 1, name: c.label("nav.sharedFiles") }),
      },
      { n: 2, find: (c) => button(c, "files.newFolder") },
      { n: 4, find: list },
    ],
  },
];
