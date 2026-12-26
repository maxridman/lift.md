import type { ShotContext, ShotDefinition } from "../shots";

/* Settings > AI Assistant and the panel. Nothing is asked: a question would call the AI. */
const PATH = "/admin/assistant";
const openButton = ({ page }: ShotContext) => page.getByTestId("assistant-open");
const panel = ({ page }: ShotContext) => page.getByTestId("assistant-panel");

export const assistantShots: readonly ShotDefinition[] = [
  {
    article: "assistant",
    id: "costs",
    path: () => PATH,
    markers: [
      { n: 1, find: openButton },
      {
        n: 5,
        find: (c) =>
          c.page.getByRole("button", {
            name: c.label("assistant.settings.changeBudget"),
            exact: true,
          }),
      },
      {
        n: 6,
        find: ({ page }) => page.locator('main div:has(> [data-slot="kpi-card"])').first(),
      },
      { n: 7, find: ({ page }) => page.locator('main section[data-slot="card"]').first() },
      { n: 8, find: ({ page }) => page.locator('main section[data-slot="card"]').nth(1) },
    ],
  },
  {
    article: "assistant",
    id: "panel",
    path: () => PATH,
    prepare: async (c) => {
      await openButton(c).click();
      await panel(c).waitFor();
    },
    markers: [
      { n: 2, find: (c) => panel(c).locator("div.overflow-y-auto") },
      { n: 3, find: (c) => panel(c).getByRole("textbox") },
      { n: 4, find: (c) => panel(c).getByRole("switch") },
    ],
  },
];
