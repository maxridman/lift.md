import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { PERMISSION_CODES } from "@/platform/actor";

import { HELP_ARTICLES } from "./articles";
import { HELP_LOCALES } from "./engine/article";
import {
  GUIDE_TARGETS,
  type GuideTargetId,
  isFixedPage,
  returnIndex,
  startIndex,
} from "./engine/guide";

/**
 * On-screen guides (ADR-105 step 1): a renamed or removed control, a step
 * without text or a target nobody renders fails here, before a person sees a
 * guide that points at nothing. The browser check is tests/e2e/guides.spec.ts.
 */
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return sources(full);
    return e.name.endsWith(".tsx") || (e.name.endsWith(".ts") && !e.name.endsWith(".test.ts"))
      ? [full]
      : [];
  });
}

const CODE = sources(join(process.cwd(), "src"))
  .filter((f) => !f.includes(".test.") && !f.includes(join("modules", "help")))
  .map((f) => readFileSync(f, "utf8"))
  .join("\n");

const GUIDES = HELP_ARTICLES.flatMap((a) =>
  (a.guides ?? []).map((guide) => ({ article: a, guide })),
);

/** The control exists: its own guideId, or a drawer form with that field. */
function rendered(id: string): boolean {
  if (CODE.includes(`"${id}"`)) return true;
  if (id.startsWith("table.")) return CODE.includes(`tableId="${id.slice(6)}"`);
  const dot = id.indexOf(".");
  const field = id.slice(dot + 1);
  return (
    CODE.includes(`formId="${id.slice(0, dot)}"`) &&
    (field === "submit" || CODE.includes(`name: "${field}"`))
  );
}

describe("guide targets", () => {
  it("are all rendered by the CRM's code", () => {
    expect(Object.keys(GUIDE_TARGETS).filter((id) => !rendered(id))).toEqual([]);
  });

  it("cover every guideId in the code", () => {
    const used = [...CODE.matchAll(/(?:guideId|data-guide)="([^"]+)"/g)].map((m) => m[1]!);
    expect(used.length).toBeGreaterThan(10);
    expect(used.filter((id) => !(id in GUIDE_TARGETS))).toEqual([]);
  });

  it("are all used by a guide", () => {
    const used = new Set<GuideTargetId | undefined>(
      GUIDES.flatMap(({ guide }) => guide.steps.map((s) => s.target)),
    );
    expect(Object.keys(GUIDE_TARGETS).filter((id) => !used.has(id as GuideTargetId))).toEqual([]);
  });
});

describe("guides", () => {
  it("cover the ten jobs of step 1, with unique ids", () => {
    const ids = GUIDES.map(({ guide }) => guide.id);
    expect(ids.length).toBeGreaterThanOrEqual(10);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(GUIDES.map((g) => [g.guide.id, g] as const))("%s is complete", (_, g) => {
    const { article, guide } = g;
    // The same how-to, step by step, in every language.
    const counts = HELP_LOCALES.map((l) => article.text[l].howTo[guide.howTo]?.steps.length ?? 0);
    expect(new Set(counts).size, "steps per language").toBe(1);
    for (const s of guide.steps) {
      expect(s.textStep, "textStep").toBeGreaterThanOrEqual(0);
      expect(s.textStep, "textStep").toBeLessThan(counts[0]!);
    }
    // Shown in the written order, starting on a page the player can link to.
    const order = guide.steps.map((s) => s.textStep);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(isFixedPage(guide.steps[0]!.page)).toBe(true);
    expect(guide.steps.every((s) => article.routes.includes(s.page))).toBe(true);
    // A guide needs its own permissions and ends where the data is saved.
    expect(guide.permissions.length).toBeGreaterThan(0);
    for (const p of guide.permissions) expect(PERMISSION_CODES).toContain(p);
    const last = guide.steps.at(-1)!;
    expect(GUIDE_TARGETS[last.target!]).toBe("commit");
    // A step that opens another record's page is one where the person chooses or saves.
    guide.steps.forEach((s, i) => {
      const next = guide.steps[i + 1];
      if (!next || next.page === s.page) return;
      expect(["choose", "commit"]).toContain(GUIDE_TARGETS[s.target!]);
    });
  });
});

describe("where a guide starts and returns", () => {
  const steps = [
    { page: "/billing/periods" },
    { page: "/billing/periods/[month]" },
    { page: "/billing/periods/[month]" },
  ];
  it("starts at the page the reader is on", () => {
    expect(startIndex(steps, "/billing/periods")).toBe(0);
    expect(startIndex(steps, "/billing/periods/2026-11")).toBe(1);
    expect(startIndex(steps, "/help/billing-periods")).toBe(0);
  });
  it("returns to the nearest page it can link to", () => {
    expect(returnIndex(steps, 2)).toBe(0);
    expect(returnIndex([{ page: "/tasks" }, { page: "/tasks" }], 1)).toBe(0);
    expect(returnIndex([{ page: "/x/[id]" }], 0)).toBeNull();
  });
});
