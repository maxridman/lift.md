import type { ShotContext, ShotDefinition } from "../shots";

/*
 * The profile of the run's Global Admin: Photo, Sign-in codes (a 2FA role), the
 * folded Notifications card and Telegram (not linked). The second and third
 * shots open the Notifications card; it is long, so the third scrolls to Save.
 */
const PATH = "/profile";

/** A Card by its title. */
const card = ({ page }: ShotContext, title: string) =>
  page.locator('section[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });

/** The folding Notifications card. */
const notices = (c: ShotContext) =>
  c.page.locator('details[data-slot="fold-card"]').filter({
    has: c.page.locator("summary", { hasText: c.label("noticeSettings.title") }),
  });

const saveButton = (c: ShotContext) =>
  notices(c).getByRole("button", { name: c.label("noticeSettings.save"), exact: true });

async function openNotices(c: ShotContext): Promise<void> {
  await notices(c).locator("summary").click();
  await notices(c).locator("table").waitFor();
}

export const profileShots: readonly ShotDefinition[] = [
  {
    article: "profile",
    id: "page",
    path: () => PATH,
    markers: [
      { n: 10, find: (c) => card(c, c.label("userPhoto.title")) },
      { n: 1, find: (c) => card(c, c.label("codeSettings.title")) },
      { n: 2, find: (c) => notices(c) },
      { n: 7, find: (c) => card(c, c.label("telegram.link.title")) },
      {
        n: 8,
        find: (c) =>
          c.page
            .getByRole("button", { name: new RegExp(`, ${c.label("shell.user.open")}$`) })
            .first(),
      },
    ],
  },
  {
    article: "profile",
    id: "notices",
    path: () => PATH,
    prepare: async (c) => {
      await openNotices(c);
      await notices(c).evaluate((el) => el.scrollIntoView({ block: "start" }));
    },
    markers: [
      { n: 3, find: (c) => notices(c).locator("table") },
      {
        n: 4,
        find: (c) =>
          notices(c)
            // Exactly "Quiet hours": "In quiet hours" (the mode's label) contains it too.
            .locator("label")
            .filter({ hasText: new RegExp(`^${c.label("noticeSettings.quiet.label")}$`) })
            .locator("xpath=../../.."),
      },
    ],
  },
  {
    article: "profile",
    id: "limits",
    path: () => PATH,
    prepare: async (c) => {
      await openNotices(c);
      await saveButton(c).evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
    markers: [
      {
        n: 5,
        find: (c) =>
          notices(c)
            .locator(
              `[data-slot="select-trigger"][aria-label="${c.label("noticeSettings.burst.label")}"]`,
            )
            .locator(".."),
      },
      { n: 6, find: saveButton },
    ],
  },
  {
    article: "profile",
    id: "calendar-link",
    path: () => PATH,
    prepare: async (c) => {
      await card(c, c.label("tasks.calendarLink.title")).evaluate((el) =>
        el.scrollIntoView({ block: "center" }),
      );
    },
    markers: [{ n: 9, find: (c) => card(c, c.label("tasks.calendarLink.title")) }],
  },
  {
    article: "profile",
    id: "devices",
    path: () => PATH,
    prepare: async (c) => {
      await openNotices(c);
      await c.page
        .getByTestId("push-devices")
        .evaluate((el) => el.scrollIntoView({ block: "center" }));
    },
    markers: [{ n: 11, find: (c) => c.page.getByTestId("push-devices") }],
  },
];
