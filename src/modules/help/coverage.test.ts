import { readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { RELEASES } from "@/modules/news";

import { HELP_ARTICLES } from "./articles";
import { HELP_BACKLOG } from "./backlog";
import { HELP_LOCALES } from "./engine/article";
import { routeMatches } from "./engine/match";

/**
 * Help coverage (ADR-100): every window has a help article, or is on the
 * backlog list, which may only shrink. Help's own pages need none.
 */
const APP = join(process.cwd(), "src", "app", "[locale]");

function pageRoutes(dir: string, prefix: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "page.tsx") {
        const rel = relative(dir, d)
          .split(sep)
          .filter((s) => s && !/^\(.*\)$/.test(s));
        out.push(`${prefix}/${rel.join("/")}`.replace(/\/$/, "") || "/");
      }
    }
  };
  walk(dir);
  return out;
}

const ROUTES = [...pageRoutes(join(APP, "(app)"), ""), ...pageRoutes(join(APP, "m"), "/m")]
  .filter((r) => r !== "/help" && !r.startsWith("/help/"))
  .sort();

const covered = (route: string) => HELP_ARTICLES.some((a) => a.routes.some((r) => r === route));

describe("help coverage", () => {
  it("finds the CRM's pages", () => {
    expect(ROUTES).toContain("/servicing/board");
    expect(ROUTES).toContain("/m/elevators/[id]");
    expect(ROUTES.length).toBeGreaterThan(50);
  });

  it("gives every page an article or a backlog line", () => {
    const missing = ROUTES.filter((r) => !covered(r) && !HELP_BACKLOG.includes(r));
    expect(missing, "write a help article for these pages (src/modules/help/articles)").toEqual([]);
  });

  it("keeps the backlog to pages that exist and still lack an article", () => {
    expect(
      HELP_BACKLOG.filter((r) => !ROUTES.includes(r)),
      "remove from backlog: page gone",
    ).toEqual([]);
    expect(HELP_BACKLOG.filter(covered), "remove from backlog: article written").toEqual([]);
  });

  it("points every article at real pages", () => {
    for (const a of HELP_ARTICLES) {
      for (const r of a.routes) expect(ROUTES, `${a.id}: ${r}`).toContain(r);
      expect(routeMatches(a.routes[0]!, a.routes[0]!.replace(/\[[^\]]+\]/g, "x"))).toBe(true);
    }
  });

  it("gives every article unique id, all three languages and related ids that exist", () => {
    const ids = HELP_ARTICLES.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of HELP_ARTICLES) {
      expect(a.id).toMatch(/^[a-z0-9-]+$/);
      for (const l of HELP_LOCALES) {
        const t = a.text[l];
        expect(t.title.trim(), `${a.id} ${l}`).not.toBe("");
        expect(t.purpose.trim(), `${a.id} ${l}`).not.toBe("");
        expect(t.access.length, `${a.id} ${l} access`).toBeGreaterThan(0);
        expect(t.screen.length, `${a.id} ${l} screen`).toBeGreaterThan(0);
        expect(t.howTo.length, `${a.id} ${l} howTo`).toBeGreaterThan(0);
      }
      // The numbered screen parts match the screenshot markers, so every language has as many.
      const parts = HELP_LOCALES.map((l) => a.text[l].screen.length);
      expect(new Set(parts).size, `${a.id} screen parts per language`).toBe(1);
      for (const r of a.related ?? []) expect(ids).toContain(r);
      // An article follows its window's permission, so help never shows a window the reader can't open.
      expect(a.permissions.length, `${a.id} permissions`).toBeGreaterThan(0);
    }
  });

  it("links every release note to a help article that exists", () => {
    const ids = HELP_ARTICLES.map((a) => a.id);
    for (const release of RELEASES) {
      for (const item of release.items) {
        if (item.help) expect(ids, `${release.name} ${item.id}`).toContain(item.help);
      }
    }
  });
});
