import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Administration > Users: the list (with the Users / Roles tabs the Global
 * Admin sees), the New user drawer, then the first user's page. The page's
 * buttons depend on the user's status, so the whole header is one marker.
 */
const LIST = "/admin/users";

const filterButton = (c: ShotContext, key: string) =>
  c.page
    .locator('main [data-slot="filter-bar"]')
    .first()
    .getByRole("button", { name: c.label(key), exact: true });

const card = ({ page }: ShotContext, title: string) =>
  page
    .locator('main section[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) })
    .first();

const foldCard = ({ page }: ShotContext, title: string) =>
  page
    .locator('main details[data-slot="fold-card"]')
    .filter({ has: page.getByRole("heading", { level: 2, name: title, exact: true }) })
    .first();

const newButton = (c: ShotContext) =>
  c.page.getByRole("button", { name: c.label("users.new"), exact: true }).first();

export const usersShots: readonly ShotDefinition[] = [
  {
    article: "users",
    id: "list",
    path: () => LIST,
    markers: [
      {
        n: 1,
        find: (c) => c.page.locator(`main nav[aria-label="${c.label("nav.adminTabs")}"]`).first(),
      },
      {
        n: 2,
        find: (c) => c.page.locator(`main input[aria-label="${c.label("users.search")}"]`).first(),
      },
      { n: 3, find: (c) => filterButton(c, "users.role") },
      { n: 4, find: (c) => filterButton(c, "users.status") },
      { n: 5, find: newButton },
      { n: 6, find: ({ page }) => page.locator("main table tbody tr").first() },
    ],
  },
  {
    article: "users",
    id: "new",
    path: () => LIST,
    prepare: async (c) => {
      await newButton(c).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 7, find: ({ page }) => page.getByRole("dialog") }],
  },
  {
    article: "users",
    id: "user",
    path: () => LIST,
    prepare: async (c) => {
      await c.page.locator("main a[data-row-link]:visible").first().click();
      await card(c, c.label("users.profile")).waitFor();
    },
    markers: [
      {
        n: 8,
        find: ({ page }) =>
          page
            .locator("main header")
            .filter({ has: page.locator("h1") })
            .first(),
      },
      {
        n: 9,
        find: (c) => c.page.locator(`main [aria-label="${c.label("users.changeRole")}"]`).first(),
      },
      { n: 11, find: (c) => card(c, c.label("users.sessions.title")) },
      {
        n: 12,
        find: (c) => c.page.getByText(c.label("userPhoto.hint"), { exact: true }).locator("../.."),
      },
    ],
  },
  {
    article: "users",
    id: "permissions",
    path: () => LIST,
    prepare: async (c) => {
      // The last user is not a Global Admin, whose permissions can't be changed.
      await c.page.locator("main a[data-row-link]:visible").last().click();
      await card(c, c.label("users.profile")).waitFor();
      const permissions = foldCard(c, c.label("users.permissionsTitle"));
      await permissions.locator("summary").click();
      await permissions
        .locator('input[type="search"]')
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
    markers: [{ n: 10, find: (c) => foldCard(c, c.label("users.permissionsTitle")) }],
  },
];
