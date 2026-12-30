import { describe, expect, it } from "vitest";
import { LOADING_STEPS, pagePath, reached, showsWindow } from "./steps";

describe("loading steps", () => {
  it("shows the bar first and the buttons last", () => {
    expect(LOADING_STEPS.map((s) => [s.step, s.afterMs])).toEqual([
      ["bar", 300],
      ["window", 2000],
      ["longer", 5000],
      ["late", 10000],
    ]);
  });

  it("knows which steps are behind", () => {
    expect(reached("window", "bar")).toBe(true);
    expect(reached("none", "bar")).toBe(false);
  });

  it("covers another page after 2 s, the same page (search, filters) only when late", () => {
    expect(showsWindow("bar", false)).toBe(false);
    expect(showsWindow("window", false)).toBe(true);
    expect(showsWindow("longer", true)).toBe(false);
    expect(showsWindow("late", true)).toBe(true);
  });
});

describe("pagePath", () => {
  it.each([
    ["/ru/tasks?f.source=project#top", "/tasks"],
    ["/ro", "/"],
    ["/en/", "/"],
    ["/register/clients/", "/register/clients"],
    ["https://crm.example/ru/billing/acts", "/billing/acts"],
  ])("reads %s as %s", (href, path) => {
    expect(pagePath(href, "https://crm.example")).toBe(path);
  });

  it("keeps the current page for a query alone", () => {
    expect(pagePath("?month=2026-12", "https://crm.example/ru/servicing/act-edits?q=1")).toBe(
      "/servicing/act-edits",
    );
  });
});
