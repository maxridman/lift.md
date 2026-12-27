import type { ShotContext, ShotDefinition } from "../shots";

/**
 * My Files and Shared Files. The demo seed holds no folders, so the shots make
 * a few themselves; the names stay Romanian in every language.
 */
const withFolders = (names: readonly string[]) => async (c: ShotContext) => {
  await list(c).waitFor();
  for (const name of names) {
    if ((await list(c).getByRole("link", { name, exact: true }).count()) > 0) continue;
    await button(c, "files.newFolder").click();
    const field = c.page.getByRole("dialog").getByRole("textbox");
    await field.fill(name);
    await field.press("Enter");
    await list(c).getByRole("link", { name, exact: true }).waitFor();
  }
};

const list = (c: ShotContext) =>
  c.page
    .locator(`ul[aria-label="${c.label("files.contents")}"]`)
    .or(c.page.locator('[data-slot="empty-state"]'))
    .first();

const button = (c: ShotContext, key: string) =>
  c.page.getByRole("button", { name: c.label(key), exact: true }).first();

/** The tree beside the list on a wide screen, the button that opens it on a phone. */
const tree = (c: ShotContext) =>
  c.page
    .getByRole("navigation", { name: c.label("files.tree") })
    .or(button(c, "files.tree"))
    .filter({ visible: true })
    .first();

const search = (c: ShotContext) => c.page.getByRole("search").filter({ visible: true }).last();

export const filesShots: readonly ShotDefinition[] = [
  {
    article: "files",
    id: "my",
    path: () => "/files/my",
    prepare: withFolders(["Concedii", "Rapoarte lunare"]),
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("heading", { level: 1, name: c.label("nav.myFiles") }),
      },
      { n: 2, find: (c) => button(c, "files.newFolder") },
      { n: 3, find: (c) => button(c, "files.upload") },
      { n: 4, find: list },
      { n: 6, find: tree },
      { n: 7, find: search },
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
    prepare: withFolders(["Contracte 2026", "Montaj", "Proceduri interne"]),
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("heading", { level: 1, name: c.label("nav.sharedFiles") }),
      },
      { n: 2, find: (c) => button(c, "files.newFolder") },
      { n: 4, find: list },
      { n: 6, find: tree },
      { n: 7, find: search },
    ],
  },
];
