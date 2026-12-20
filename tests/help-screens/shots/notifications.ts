import type { ShotContext, ShotDefinition } from "../shots";

/*
 * All Notifications and the bell. The run's Global Admin is a fresh account
 * that may have no notices yet, so no marker depends on a notice row or on
 * "Mark all as read" (shown only while some are unread).
 */
const PATH = "/notifications";

/** The bell: its label is "Notifications" or "Notifications, N unread". */
const bell = (c: ShotContext) =>
  c.page
    .locator(
      `[aria-label^="${c.label("shell.notifications.label")}"][title^="${c.label("shell.notifications.label")}"]`,
    )
    .first();

export const notificationsShots: readonly ShotDefinition[] = [
  {
    article: "notifications",
    id: "page",
    path: () => PATH,
    markers: [
      { n: 1, find: bell },
      {
        n: 3,
        find: (c) =>
          c.page.getByRole("heading", {
            level: 1,
            name: c.label("notifications.all.title"),
            exact: true,
          }),
      },
      {
        n: 4,
        find: (c) =>
          c.page.locator('section[data-slot="card"]').filter({
            has: c.page.getByRole("heading", {
              name: c.label("notifications.all.listTitle"),
              exact: true,
            }),
          }),
      },
      {
        n: 5,
        find: (c) =>
          c.page
            .getByRole("button", { name: new RegExp(`, ${c.label("shell.user.open")}$`) })
            .first(),
      },
    ],
  },
  {
    article: "notifications",
    id: "bell",
    path: () => PATH,
    prepare: async (c) => {
      await bell(c).click();
      await c.page.locator('[data-slot="popover-content"]').waitFor();
    },
    markers: [
      { n: 1, find: bell },
      { n: 2, find: ({ page }) => page.locator('[data-slot="popover-content"]') },
    ],
  },
];
