import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Administration > Roles: the list, then the New role page (it shows the
 * three name fields a custom role has) and its Create role button at the end
 * of the long permission card.
 */
const LIST = "/admin/roles";
const NEW = "/admin/roles/new";

const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) })
    .first();

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A field by the start of its label (a required one ends in "*"). */
const field = ({ page, label }: ShotContext, key: string) =>
  page
    .locator('main [data-slot="field"]')
    .filter({
      has: page
        .locator('[data-slot="label"]')
        .filter({ hasText: new RegExp(`^${escape(label(key))}`) }),
    })
    .first();

const createButton = (c: ShotContext) =>
  c.page.getByRole("button", { name: c.label("roleAdmin.create"), exact: true });

const columnHeader = (c: ShotContext, key: string) =>
  c.page.getByRole("columnheader", { name: c.label(key), exact: true }).first();

export const rolesShots: readonly ShotDefinition[] = [
  {
    article: "roles",
    id: "list",
    path: () => LIST,
    markers: [
      {
        n: 1,
        find: (c) => c.page.locator(`main nav[aria-label="${c.label("nav.adminTabs")}"]`).first(),
      },
      {
        n: 2,
        find: (c) =>
          c.page.locator(`main input[aria-label="${c.label("roleAdmin.search")}"]`).first(),
      },
      {
        n: 3,
        find: (c) =>
          c.page.getByRole("link", { name: c.label("roleAdmin.new"), exact: true }).first(),
      },
      { n: 4, find: (c) => columnHeader(c, "roleAdmin.type") },
      { n: 5, find: (c) => columnHeader(c, "roleAdmin.signIn") },
      { n: 6, find: ({ page }) => page.locator("main table tbody tr").first() },
    ],
  },
  {
    article: "roles",
    id: "role",
    path: () => NEW,
    prepare: async (c) => {
      await card(c, c.label("roleAdmin.namesTitle")).waitFor();
    },
    markers: [
      { n: 7, find: (c) => card(c, c.label("roleAdmin.namesTitle")) },
      { n: 8, find: (c) => field(c, "roleAdmin.sessionClass") },
      { n: 9, find: (c) => card(c, c.label("roleAdmin.permissionsTitle")) },
    ],
  },
  {
    article: "roles",
    id: "save",
    path: () => NEW,
    prepare: async (c) => {
      await createButton(c).evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
    markers: [{ n: 10, find: createButton }],
  },
];
