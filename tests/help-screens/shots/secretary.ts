import type { ShotContext, ShotDefinition } from "../shots";

/* Settings > Voice Secretary and the call window. The line is refused before it starts: no call is made. */
const PATH = "/admin/secretary";
const openButton = ({ page }: ShotContext) => page.getByTestId("secretary-open");
const panel = ({ page }: ShotContext) => page.getByTestId("call-panel");
const button = (c: ShotContext, key: string) =>
  c.page.getByRole("button", { name: c.label(key), exact: true });
const card = ({ page }: ShotContext, at: number) =>
  page.locator('main section[data-slot="card"]').nth(at);

export const secretaryShots: readonly ShotDefinition[] = [
  {
    article: "secretary",
    id: "settings",
    path: () => PATH,
    markers: [
      { n: 1, find: openButton },
      { n: 5, find: (c) => button(c, "secretary.settings.changeCharacter") },
      {
        n: 6,
        find: ({ page }) => page.locator('main div:has(> [data-slot="kpi-card"])').first(),
      },
      { n: 7, find: (c) => card(c, 1) },
    ],
  },
  {
    article: "secretary",
    id: "questions",
    path: () => PATH,
    // Below everyone's formats, so it has its own picture.
    prepare: (c) => card(c, 2).scrollIntoViewIfNeeded(),
    markers: [{ n: 8, find: (c) => card(c, 2) }],
  },
  {
    article: "secretary",
    id: "call",
    path: () => PATH,
    prepare: async (c) => {
      // The browser never answers for the microphone, so the window stays as it opens.
      await c.page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = () => new Promise(() => undefined);
      });
      await openButton(c).click();
      await panel(c).waitFor();
    },
    markers: [
      { n: 2, find: (c) => panel(c).getByTestId("call-status") },
      { n: 3, find: (c) => panel(c).getByRole("log") },
      {
        n: 4,
        find: (c) =>
          panel(c).getByRole("button", { name: c.label("secretary.call.hangUp"), exact: true }),
      },
    ],
  },
];
