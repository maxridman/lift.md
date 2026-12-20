import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Settings > Notification Templates. The demo seed may have no templates, so
 * the list marker is the whole table; the second shot opens the empty
 * "Add template" form (nothing is saved).
 */
const PATH = "/admin/notification-templates";

const addButton = (c: ShotContext) =>
  c.page.getByRole("button", { name: c.label("notifications.clientTemplates.add"), exact: true });

export const notificationTemplatesShots: readonly ShotDefinition[] = [
  {
    article: "notification-templates",
    id: "list",
    path: () => PATH,
    markers: [
      { n: 1, find: addButton },
      { n: 2, find: ({ page }) => page.locator('main [data-slot="data-table"]').first() },
    ],
  },
  {
    article: "notification-templates",
    id: "form",
    path: () => PATH,
    prepare: async (c) => {
      await addButton(c).click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 3, find: ({ page }) => page.getByRole("dialog") }],
  },
];
