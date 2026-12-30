import { readFileSync } from "node:fs";
import path from "node:path";

import type { ShotContext, ShotDefinition } from "../shots";

/*
 * The phone (/m): the field home and an elevator's phone page.
 *
 * The field home sends office roles (the Global Admin of the run) to the full
 * CRM unless `?lift=` is given, so the home opens with a search that finds
 * nothing. It also follows the user's saved language, not the URL's, so the
 * shot switches the language in the account menu when the page came up in
 * another one (a user's own preference, no business change).
 */

const NO_MATCH = "/m?lift=zzzz";
/** The two message keys these shots read to tell the account's language. */
type Messages = { field: { openLift: string }; shell: { user: { open: string } } };
const read = (l: string): Messages =>
  JSON.parse(readFileSync(path.join(process.cwd(), "messages", `${l}.json`), "utf8")) as Messages;
const MESSAGES = { ro: read("ro"), ru: read("ru"), en: read("en") } as const;
type Locale = keyof typeof MESSAGES;
const LOCALES = Object.keys(MESSAGES) as Locale[];

/** The shot's language, recognised by one of its labels. */
const shotLocale = (c: ShotContext): Locale =>
  LOCALES.find((l) => MESSAGES[l].field.openLift === c.label("field.openLift")) ?? "ro";

/** Puts the field home in the shot's language through the account menu, if needed. */
async function homeInShotLanguage(c: ShotContext): Promise<void> {
  const want = shotLocale(c);
  const shown = (await c.page.locator("html").getAttribute("lang")) as Locale | null;
  if (shown === want || !shown || !(shown in MESSAGES)) return;
  await c.page.getByRole("button", { name: MESSAGES[shown].shell.user.open, exact: true }).click();
  await c.page.getByRole("menu").locator(`[lang="${want}"]`).click();
  await c.page.waitForURL(new RegExp(`/${want}/m`));
  await c.page.waitForLoadState("networkidle");
}

/** A Card by its title. */
const card = ({ page }: ShotContext, title: string) =>
  page.locator('section[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });

/** A folding card (details/summary) by its title. */
const fold = ({ page }: ShotContext, title: string) =>
  page.locator("details").filter({ has: page.locator("summary", { hasText: title }) });

export const phoneShots: readonly ShotDefinition[] = [
  {
    article: "phone",
    id: "home",
    path: () => NO_MATCH,
    prepare: homeInShotLanguage,
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("button", { name: c.label("shell.user.open"), exact: true }),
      },
      {
        n: 2,
        find: (c) =>
          c.page.getByRole("button", { name: c.label("field.scanSticker"), exact: true }),
      },
      { n: 3, find: ({ page }) => page.locator("main form").first() },
      {
        n: 4,
        find: (c) => c.page.getByRole("link", { name: c.label("field.nearMe"), exact: true }),
      },
      { n: 5, find: (c) => card(c, c.label("field.attention")) },
    ],
  },
  {
    article: "phone",
    id: "tasks",
    path: () => NO_MATCH,
    prepare: async (c) => {
      await homeInShotLanguage(c);
      await card(c, c.label("field.myTasks")).scrollIntoViewIfNeeded();
    },
    markers: [{ n: 6, find: (c) => card(c, c.label("field.myTasks")) }],
  },
  {
    article: "phone",
    id: "elevator",
    // The first elevator of the register, opened on its phone page.
    path: () => "/register/elevators",
    prepare: async ({ page }) => {
      const link = page.locator('a[data-row-link][href*="/register/elevators/"]').first();
      await link.waitFor({ state: "attached" });
      const id = ((await link.getAttribute("href")) ?? "").split("/").pop() ?? "";
      const locale = new URL(page.url()).pathname.split("/")[1] ?? "ro";
      await page.goto(`/${locale}/m/elevators/${id}`, { waitUntil: "networkidle" });
      await page.locator('[data-slot="elevator-photo"]').waitFor();
    },
    markers: [
      { n: 7, find: ({ page }) => page.locator('[data-slot="elevator-photo"]') },
      { n: 8, find: (c) => card(c, c.label("register.elevator.service")) },
      { n: 9, find: (c) => fold(c, c.label("register.elevator.equipment")) },
      { n: 10, find: (c) => fold(c, c.label("register.map.location")) },
      { n: 13, find: (c) => card(c, c.label("register.elevator.linkUps.title")) },
      { n: 11, find: ({ page }) => page.getByTestId("servicing-history") },
      {
        n: 12,
        find: (c) =>
          c.page
            .getByRole("button", { name: c.label("servicing.field.addVisit"), exact: true })
            .locator(".."),
      },
    ],
  },
];
