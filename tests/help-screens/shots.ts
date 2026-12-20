import type { Locator, Page } from "@playwright/test";

/**
 * What `pnpm help:screens` photographs (ADR-100). Each shot opens a window on
 * the demo data, optionally clicks into it, and names the parts to number.
 * Marker numbers are the article's screen-part numbers (1 = first part).
 * `label(key)` is the window's own text in the shot's language, so the
 * selectors work in ro, ru and en without extra attributes in the pages.
 */
export interface ShotContext {
  page: Page;
  label: (key: string) => string;
}

export interface ShotDefinition {
  article: string;
  id: string;
  /** Path after the locale, e.g. "/servicing/board". */
  path: (ctx: ShotContext) => string;
  /** Clicks to make before the picture (open a card, a tab). */
  prepare?: (ctx: ShotContext) => Promise<void>;
  markers: readonly { n: number; find: (ctx: ShotContext) => Locator }[];
}

const aria = (ctx: ShotContext, key: string, tag = "*") =>
  ctx.page.locator(`${tag}[aria-label="${ctx.label(key)}"]`).first();

/** Broken elevators of this month, so the picture shows stops and red days. */
const BOARD = "/servicing/board?state=out_broken";

/** The first elevator row of the Elevator Board list. */
const firstBoardRow = ({ page }: ShotContext) => page.locator("li[data-elevator]").first();

export const SHOTS: readonly ShotDefinition[] = [
  {
    article: "elevator-board",
    id: "board",
    path: () => BOARD,
    markers: [
      { n: 1, find: (c) => aria(c, "servicing.board.views") },
      { n: 2, find: (c) => aria(c, "servicing.board.filters") },
      { n: 3, find: (c) => aria(c, "servicing.board.search", "input") },
      { n: 4, find: (c) => aria(c, "servicing.board.groupBy") },
      { n: 5, find: (c) => aria(c, "servicing.board.city") },
      { n: 6, find: (c) => aria(c, "servicing.board.month") },
      { n: 7, find: (c) => firstBoardRow(c).locator("> span").nth(1) },
      { n: 8, find: (c) => firstBoardRow(c) },
    ],
  },
  {
    article: "elevator-board",
    id: "card",
    path: () => BOARD,
    prepare: async (c) => {
      await firstBoardRow(c).locator("button").first().click();
      await c.page.getByRole("dialog").waitFor();
    },
    markers: [{ n: 9, find: ({ page }) => page.getByRole("dialog") }],
  },
];
