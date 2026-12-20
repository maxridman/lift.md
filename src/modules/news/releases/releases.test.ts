import { describe, expect, it } from "vitest";

import { HELP_SECTIONS } from "@/modules/help";

import { NEWS_LOCALES } from "../engine/news";
import { RELEASES } from "./index";

/** Release notes are code (ADR-100): every line is complete in ro, ru and en. */
describe("release notes", () => {
  it("names each version once, with a real date", () => {
    const names = RELEASES.map((r) => r.name);
    expect(new Set(names).size).toBe(names.length);
    for (const r of RELEASES) {
      expect(r.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(r.date))).toBe(false);
      expect(r.items.length, r.name).toBeGreaterThan(0);
    }
  });

  it("gives every update its own version, YYYY.MM.DD.N on its own day, listed in order", () => {
    for (const r of RELEASES) {
      const m = /^(\d{4})\.(\d{2})\.(\d{2})\.([1-9]\d?)$/.exec(r.name);
      expect(m, r.name).not.toBeNull();
      expect(`${m![1]}-${m![2]}-${m![3]}`, r.name).toBe(r.date);
    }
    const order = RELEASES.map((r) => r.name);
    const sorted = [...order].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    expect(order).toEqual(sorted);
  });

  it("writes every change in all three languages, in a known section, with unique ids", () => {
    for (const r of RELEASES) {
      const ids = r.items.map((i) => i.id);
      expect(new Set(ids).size, r.name).toBe(ids.length);
      for (const item of r.items) {
        expect(HELP_SECTIONS, `${r.name} ${item.id}`).toContain(item.section);
        for (const l of NEWS_LOCALES) {
          expect(item.text[l]?.trim(), `${r.name} ${item.id} ${l}`).toBeTruthy();
        }
        for (const n of item.suggestions ?? []) expect(Number.isInteger(n) && n > 0).toBe(true);
      }
    }
  });
});
