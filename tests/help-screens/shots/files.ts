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

/** Deletes these folders of My Files, so that the bin has something to show. */
const withBinned = (names: readonly string[]) => async (c: ShotContext) => {
  const bin = c.page.locator(`ul[aria-label="${c.label("files.bin.items")}"]`);
  await bin.or(c.page.locator('[data-slot="empty-state"]')).first().waitFor();
  const here = c.page.url();
  const missing: string[] = [];
  for (const name of names) {
    if ((await bin.getByText(name, { exact: true }).count()) === 0) missing.push(name);
  }
  if (missing.length === 0) return;
  await c.page.goto(here.replace("/files/bin", "/files/my"));
  await withFolders(missing)(c);
  for (const name of missing) {
    const row = list(c).getByRole("listitem").filter({ hasText: name });
    await row.getByRole("button").last().click();
    await c.page.getByRole("menuitem", { name: c.label("files.delete") }).click();
    const ask = c.page.getByRole("alertdialog").or(c.page.getByRole("dialog"));
    await ask.getByRole("button", { name: c.label("files.delete"), exact: true }).click();
    await row.waitFor({ state: "detached" });
  }
  await c.page.goto(here);
  await bin.waitFor();
};

/** Makes external links to these folders of My Files, each for one recipient. */
const withLinks = (links: readonly (readonly [string, string])[]) => async (c: ShotContext) => {
  const made = c.page.locator(`ul[aria-label="${c.label("files.links.items")}"]`);
  await made.or(c.page.locator('[data-slot="empty-state"]')).first().waitFor();
  const here = c.page.url();
  const missing: (readonly [string, string])[] = [];
  for (const link of links) {
    if ((await made.getByText(link[0], { exact: true }).count()) === 0) missing.push(link);
  }
  if (missing.length === 0) return;
  await c.page.goto(here.replace("/files/links", "/files/my"));
  await withFolders(missing.map(([name]) => name))(c);
  for (const [name, recipient] of missing) {
    await list(c)
      .getByRole("listitem")
      .filter({ hasText: name })
      .getByRole("button")
      .last()
      .click();
    await c.page.getByRole("menuitem", { name: c.label("files.links.menu") }).click();
    const form = c.page.getByRole("dialog").filter({ has: c.page.locator("input") });
    await form.getByLabel(c.label("files.links.recipient")).fill(recipient);
    await form.getByRole("button", { name: c.label("files.links.create"), exact: true }).click();
    await form.getByRole("button", { name: c.label("files.links.done"), exact: true }).click();
    await form.waitFor({ state: "detached" });
  }
  await c.page.goto(here);
  await made.waitFor();
};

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
  {
    article: "files",
    id: "bin",
    path: () => "/files/bin",
    prepare: withBinned(["Oferte vechi", "Schițe"]),
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("heading", { level: 1, name: c.label("files.bin.title") }),
      },
      { n: 6, find: tree },
      { n: 8, find: (c) => c.page.locator(`ul[aria-label="${c.label("files.bin.items")}"]`) },
    ],
  },
  {
    article: "files",
    id: "links",
    path: () => "/files/links",
    prepare: withLinks([
      ["Acte 2026", "Notar"],
      ["Desene", "Proiectant"],
    ]),
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("heading", { level: 1, name: c.label("files.links.title") }),
      },
      { n: 6, find: tree },
      { n: 9, find: (c) => c.page.locator(`ul[aria-label="${c.label("files.links.items")}"]`) },
    ],
  },
];
