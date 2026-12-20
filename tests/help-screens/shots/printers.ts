import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Settings > Printers. The demo seed has no printers, so the page shows its
 * empty card and an empty job list; nothing is added. Once a demo printer
 * exists its button is gone, and marker 1 falls back to "Add Printer".
 */
const button = (c: ShotContext, key: string) =>
  c.page.getByRole("button", { name: c.label(key), exact: true });

export const printersShots: readonly ShotDefinition[] = [
  {
    article: "printers",
    id: "printers",
    path: () => "/admin/printers",
    markers: [
      { n: 1, find: (c) => button(c, "printers.addDemo").or(button(c, "printers.add")).first() },
      { n: 2, find: (c) => button(c, "printers.add") },
      { n: 3, find: ({ page }) => page.locator('main section[data-slot="card"]').first() },
      {
        n: 4,
        find: (c) =>
          c.page
            .locator('main section[data-slot="card"]')
            .filter({
              has: c.page.getByRole("heading", {
                level: 2,
                name: c.label("printers.jobs.title"),
                exact: true,
              }),
            })
            .first(),
      },
    ],
  },
];
