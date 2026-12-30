import { describe, expect, it } from "vitest";

import { homeLayoutSchema } from "@/platform/prefs";

import {
  defaultLayout,
  GRID_COLUMNS,
  HOME_AUDIENCES,
  HOME_BLOCKS,
  HOME_FIGURES,
  moveBlock,
  pickFigures,
  resolveLayout,
  spanBlocks,
  toStoredLayout,
} from "./home-layout";

describe("the start page layout", () => {
  it("starts from the audience's blocks and keeps the rest one press away", () => {
    const layout = defaultLayout(HOME_BLOCKS, "management");
    expect(layout.visible).toEqual([
      "news",
      "figures",
      "attention",
      "tasks",
      "today",
      "money",
      "topDebtors",
    ]);
    expect(layout.hidden).toContain("forecast");
    expect([...layout.visible, ...layout.hidden].sort()).toEqual([...HOME_BLOCKS].sort());
  });

  it("gives every audience My Tasks and Today", () => {
    for (const audience of HOME_AUDIENCES) {
      expect(defaultLayout(HOME_BLOCKS, audience).visible).toEqual(
        expect.arrayContaining(["tasks", "today"]),
      );
    }
  });

  it("never shows or offers a block the reader may not see", () => {
    const layout = resolveLayout(["news", "tasks", "today"], "accounting", {
      v: 1,
      order: ["closing", "tasks", "gone"],
      hidden: ["news", "forecast"],
    });
    expect(layout).toEqual({ visible: ["tasks", "today"], hidden: ["news"] });
  });

  it("follows the reader's own order and hidden blocks", () => {
    const own = {
      visible: ["tasks", "news", "forecast"] as const,
      hidden: HOME_BLOCKS.filter((b) => !["tasks", "news", "forecast"].includes(b)),
    };
    const stored = toStoredLayout({ visible: [...own.visible], hidden: own.hidden });
    expect(homeLayoutSchema.parse(stored)).toEqual(stored);
    expect(resolveLayout(HOME_BLOCKS, "management", stored)).toEqual({
      visible: ["tasks", "news", "forecast"],
      hidden: own.hidden,
    });
  });

  it("puts a block the saved layout doesn't know yet in its default place", () => {
    const stored = { v: 1 as const, order: ["today", "news", "figures", "tasks"], hidden: [] };
    const layout = resolveLayout(
      ["news", "figures", "attention", "tasks", "today"],
      "general",
      stored,
    );
    expect(layout.visible).toEqual(["today", "news", "figures", "attention", "tasks"]);
    // One that is not in the audience's defaults waits among the hidden ones.
    expect(resolveLayout(["news", "forecast"], "general", stored).hidden).toEqual(["forecast"]);
  });

  it("ignores a block named twice", () => {
    const stored = { v: 1 as const, order: ["tasks", "tasks", "news"], hidden: [] };
    expect(resolveLayout(["news", "tasks"], "general", stored).visible).toEqual(["tasks", "news"]);
  });

  it("moves a block to another place and stays in bounds", () => {
    expect(moveBlock(["news", "tasks", "today"], "today", 0)).toEqual(["today", "news", "tasks"]);
    expect(moveBlock(["news", "tasks", "today"], "news", 9)).toEqual(["tasks", "today", "news"]);
  });

  it("fills every row, whatever the order", () => {
    const orders = [
      [...HOME_BLOCKS],
      [...HOME_BLOCKS].reverse(),
      ["tasks", "money", "today"],
      ["tasks", "today"],
      ["money"],
    ] as (typeof HOME_BLOCKS)[number][][];
    for (const order of orders) {
      let used = 0;
      for (const { span } of spanBlocks(order)) {
        used += span;
        expect(used).toBeLessThanOrEqual(GRID_COLUMNS);
        if (used === GRID_COLUMNS) used = 0;
      }
      expect(used).toBe(0);
    }
    expect(spanBlocks(["attention", "tasks", "today"]).map((b) => b.span)).toEqual([2, 2, 2]);
    expect(spanBlocks(["tasks", "today"]).map((b) => b.span)).toEqual([3, 3]);
  });

  it("shows four figures at most, the audience's own first", () => {
    expect(pickFigures(HOME_FIGURES, "servicing")).toEqual([
      "stopped",
      "stopsToConfirm",
      "partsToApprove",
      "actEdits",
    ]);
    expect(pickFigures(["leads", "owed"], "accounting")).toEqual(["owed", "leads"]);
    expect(pickFigures([], "general")).toEqual([]);
  });
});
