import { describe, expect, it } from "vitest";

import { HELP_ARTICLES } from "../../src/modules/help/articles";
import { QUESTIONS, TRAPS } from "./questions";
import { judge, percentile, score, type Scored } from "./score";

const answer = (over: object = {}) => ({
  answered: true,
  text: "Press it.",
  guideId: null,
  articleIds: ["stops"],
  companyRule: false,
  ...over,
});

describe("the answer test's questions", () => {
  const all = Object.values(QUESTIONS).flat();

  it("are 30 per language: 25 the help covers and 5 it does not", () => {
    for (const list of Object.values(QUESTIONS)) {
      expect(list).toHaveLength(30);
      expect(list.filter((q) => q.articles)).toHaveLength(25);
    }
  });

  it("name articles and guides that exist", () => {
    const articles = new Set(HELP_ARTICLES.map((a) => a.id));
    const guides = new Set(HELP_ARTICLES.flatMap((a) => (a.guides ?? []).map((g) => g.id)));
    const named = [
      ...all.flatMap((q) => [...(q.articles ?? []), ...(q.page ? [q.page] : [])]),
      ...TRAPS.flatMap((t) => (t.note ? [t.note.article] : [])),
    ];
    expect(named.filter((id) => !articles.has(id))).toEqual([]);
    expect(all.flatMap((q) => q.guides ?? []).filter((id) => !guides.has(id))).toEqual([]);
  });
});

describe("judge", () => {
  const covered = { text: "?", articles: ["stops"], guides: ["confirm-stop"] };

  it("takes the right article or the right guide", () => {
    expect(judge(covered, answer())).toBe("right");
    expect(judge(covered, answer({ articleIds: [], guideId: "confirm-stop" }))).toBe("right");
    expect(judge(covered, answer({ articleIds: ["tasks"] }))).toBe("wrong article");
    expect(judge(covered, answer({ answered: false }))).toBe("said it doesn't know");
    expect(judge(covered, null)).toBe("failed");
  });

  it("wants no answer where the help has none", () => {
    expect(judge({ text: "?" }, answer({ answered: false }))).toBe("right");
    expect(judge({ text: "?" }, answer())).toBe("made something up");
  });
});

describe("score", () => {
  const some = (n: number, over: Partial<Scored>): Scored[] =>
    Array.from({ length: n }, () => ({ locale: "ro", covered: true, verdict: "right", ...over }));
  const uncovered = some(14, { covered: false });

  it("passes at 90 % in every language and 14 honest refusals", () => {
    const good = [...some(9, {}), ...some(1, { verdict: "failed" }), ...uncovered];
    expect(score(good).passed).toBe(true);
    const weakRussian = [
      ...good,
      ...some(8, { locale: "ru" }),
      ...some(2, { locale: "ru", verdict: "failed" }),
    ];
    expect(score(weakRussian).passed).toBe(false);
    expect(score([...some(10, {}), ...uncovered.slice(1)]).passed).toBe(false);
    expect(score([]).passed).toBe(false);
  });

  it("reads a share of the times", () => {
    expect(percentile([4, 1, 3, 2], 0.5)).toBe(2);
    expect(percentile([4, 1, 3, 2], 0.95)).toBe(4);
    expect(percentile([], 0.5)).toBe(0);
  });
});
