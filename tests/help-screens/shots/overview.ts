import type { ShotContext, ShotDefinition } from "../shots";

/*
 * Management's start page (ADR-117). The Global Admin holds every source
 * permission, so every block can be shown. The page opens with the role's
 * usual blocks; the others are brought back in customize mode, which is
 * never saved here, so each shot starts from the usual page.
 */
const PATH = "/overview";
/** Clears the sticky top bar. */
const BAR = 80;

const block = ({ page }: ShotContext, id: string) => page.locator(`[data-block="${id}"]`);

const customize = async (c: ShotContext) => {
  await c.page.getByRole("button", { name: c.label("start.customize"), exact: true }).click();
  await hidden(c).waitFor();
};
const hidden = (c: ShotContext) =>
  c.page.getByRole("group", { name: c.label("start.hiddenTitle"), exact: true });

/** Brings hidden blocks back, one after the other at the end, and scrolls to the first. */
const show = async (c: ShotContext, ids: readonly [string, ...string[]]) => {
  await customize(c);
  for (const id of ids) {
    const name = c.label("start.show").replace("{block}", c.label(`start.blocks.${id}`));
    await hidden(c).getByRole("button", { name, exact: true }).click();
  }
  await scrollTo(c, ids[0]);
};
const scrollTo = (c: ShotContext, id: string) =>
  block(c, id).evaluate((el, bar) => {
    el.scrollIntoView({ block: "start", behavior: "instant" });
    window.scrollBy({ top: -bar, behavior: "instant" });
  }, BAR);
const markers = (from: number, ids: readonly string[]) =>
  ids.map((id, i) => ({ n: from + i, find: (c: ShotContext) => block(c, id) }));

const DETAILS = ["debtors", "forecast", "accounting", "idleDays"] as const;
const WORK = ["projects", "sales", "creditors", "closing"] as const;
const TEAMS = ["stopped", "technicians", "crew"] as const;

export const overviewShots: readonly ShotDefinition[] = [
  {
    article: "overview",
    id: "top",
    path: () => PATH,
    markers: [
      {
        n: 1,
        find: (c) => c.page.getByRole("button", { name: c.label("overview.refresh"), exact: true }),
      },
      {
        n: 2,
        find: (c) =>
          c.page
            .getByText(c.label("overview.asOf"))
            .or(c.page.getByText(c.label("overview.neverRefreshed")))
            .first(),
      },
      {
        n: 3,
        find: (c) => c.page.getByRole("button", { name: c.label("start.customize"), exact: true }),
      },
      ...markers(4, ["news", "figures", "attention", "tasks", "today"]),
    ],
  },
  {
    article: "overview",
    id: "money",
    path: () => PATH,
    prepare: (c) => scrollTo(c, "money"),
    markers: markers(9, ["money", "topDebtors"]),
  },
  {
    article: "overview",
    id: "customize",
    path: () => PATH,
    prepare: customize,
    markers: [
      { n: 11, find: hidden },
      { n: 12, find: (c) => block(c, "figures") },
      {
        n: 13,
        find: (c) => c.page.getByRole("button", { name: c.label("start.done"), exact: true }),
      },
    ],
  },
  {
    article: "overview",
    id: "details",
    path: () => PATH,
    prepare: (c) => show(c, DETAILS),
    markers: markers(14, DETAILS),
  },
  {
    article: "overview",
    id: "work",
    path: () => PATH,
    prepare: (c) => show(c, WORK),
    markers: markers(18, WORK),
  },
  {
    article: "overview",
    id: "teams",
    path: () => PATH,
    prepare: (c) => show(c, TEAMS),
    markers: markers(22, TEAMS),
  },
];
