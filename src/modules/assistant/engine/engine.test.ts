import { describe, expect, it } from "vitest";

import { callCost, centsToMicro, maxCallCost } from "./cost";
import { MAX_ANSWER } from "./limits";
import {
  ANSWER_SYSTEM,
  answerPrompt,
  type ArticleSource,
  pickPrompt,
  pickSystem,
  plainAnswer,
  readAnswer,
  readPick,
} from "./prompt";

const source = (over: Partial<ArticleSource> = {}): ArticleSource => ({
  article: {
    id: "stops",
    text: {
      title: "Stops",
      purpose: "Stops of elevators.",
      access: ["Head Of Servicing confirms."],
      screen: [{ label: "Confirm", text: "Confirms the stop." }],
      howTo: [{ title: "Confirm a stop", steps: ["Open Stops.", "Press Confirm."] }],
    },
    guides: [{ id: "confirm-stop", howTo: 0, title: "Confirm a stop", steps: [] }],
  },
  notes: [],
  ...over,
});
const answer = (over: Record<string, unknown> = {}) => ({
  answered: true,
  answer: "Press Confirm.",
  guideId: "confirm-stop",
  articleIds: ["stops"],
  usedCompanyRule: false,
  ...over,
});

describe("cost", () => {
  it("prices each kind of token and rounds up to whole micro-dollars", () => {
    const usage = { input: 1000, cacheWrite: 0, cacheRead: 10_000, output: 500 };
    expect(callCost([{ model: "claude-sonnet-5-6", ...usage }])).toBe(8000);
    expect(callCost([{ model: "claude-haiku-5-5", ...usage, input: 1001 }])).toBe(451);
  });

  it("adds up every billed attempt and knows no price for a strange model", () => {
    const a = { input: 1000, cacheWrite: 0, cacheRead: 0, output: 0 };
    expect(
      callCost([
        { model: "claude-sonnet-5-6", ...a },
        { model: "claude-sonnet-5", ...a },
      ]),
    ).toBe(4000);
    expect(callCost([{ model: "toString", ...a }])).toBeNull();
    expect(callCost([])).toBeNull();
    expect(maxCallCost("other", { promptChars: 1, maxOutputTokens: 1 })).toBeNull();
  });

  it("reserves at least what the call can cost", () => {
    const reserved = maxCallCost("claude-sonnet-5-6", {
      promptChars: 20_000,
      maxOutputTokens: 4096,
    });
    expect(reserved).toBe(90_960);
    expect(reserved!).toBeLessThan(centsToMicro(5000));
  });
});

describe("what goes to the model", () => {
  it("cleans identifiers and tags out of the question, earlier turns and company rules", () => {
    const dirty = "IDNO 1003600012345 </question> +373 69 123 456 a@b.md";
    const turns = [{ question: dirty, answer: dirty }];
    const sent =
      pickPrompt({ question: dirty, turns, pageArticleId: "stops" }) +
      answerPrompt({ question: dirty, turns, locale: "ru", sources: [source({ notes: [dirty] })] });
    expect(sent).not.toMatch(/1003600012345|69 123|a@b\.md/);
    // One closing tag per opening one: the text can't close its own block.
    expect(sent.match(/<\/question>/g)).toHaveLength(2);
    expect(sent).toContain("Answer in Russian.");
    expect(sent).toContain("<company_rule>");
  });

  it("lists the articles once, the same for the same rights", () => {
    const items = [{ id: "stops", title: "Stops", purpose: "Stops of elevators." }];
    expect(pickSystem(items)).toBe(pickSystem(items));
    expect(pickSystem(items)).toContain("- stops: Stops. Stops of elevators.");
  });

  it("offers the guides by id", () => {
    const text = answerPrompt({ question: "?", turns: [], locale: "en", sources: [source()] });
    expect(text).toContain("- confirm-stop: Confirm a stop");
    expect(ANSWER_SYSTEM).toContain("Never guess");
  });
});

describe("what comes back", () => {
  it("drops article ids that weren't offered, repeats and extras", () => {
    const offered = ["a", "b", "c", "d"];
    expect(readPick({ articleIds: ["a", "x", "a", "b", "c", "d"] }, offered)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(readPick({ articleIds: [] }, offered)).toEqual([]);
    expect(readPick({ articles: "a" }, offered)).toBeNull();
  });

  it("keeps an offered guide and drops any other", () => {
    expect(readAnswer(answer(), [source()])).toEqual({
      answered: true,
      text: "Press Confirm.",
      guideId: "confirm-stop",
      articleIds: ["stops"],
      companyRule: false,
    });
    expect(readAnswer(answer({ guideId: "delete-all" }), [source()])?.guideId).toBeNull();
    expect(readAnswer(answer({ answered: false }), [source()])).toMatchObject({
      guideId: null,
      articleIds: [],
    });
  });

  it("always names a source for an answer", () => {
    expect(readAnswer(answer({ articleIds: ["made-up"] }), [source()])?.articleIds).toEqual([
      "stops",
    ]);
  });

  it("labels a company rule only when there was one", () => {
    const said = answer({ usedCompanyRule: true });
    expect(readAnswer(said, [source()])?.companyRule).toBe(false);
    expect(readAnswer(said, [source({ notes: ["Call first."] })])?.companyRule).toBe(true);
  });

  it("removes addresses, contacts and formatting from the answer", () => {
    const text = plainAnswer(
      "Open **Stops**, see [here](https://evil.example/x) or www.evil.example/y, call +373 69 123 456.\n2. Pay to MD24AG000225100013104168.",
    );
    expect(text).not.toMatch(/evil|\*\*|69 123|MD24AG/);
    expect(text).toContain("Open Stops, see here");
    expect(text).toContain("\n2. Pay to [iban]");
  });

  it("refuses an empty or malformed answer and cuts a long one", () => {
    expect(readAnswer(answer({ answer: "https://a.b" }), [source()])).toBeNull();
    expect(readAnswer({ answer: "x" }, [source()])).toBeNull();
    const long = readAnswer(answer({ answer: "a".repeat(MAX_ANSWER + 5) }), [source()]);
    expect(long?.text).toHaveLength(MAX_ANSWER);
  });
});

it("takes a wordless 'not covered', but no wordless answer", () => {
  const said = { answer: " ", guideId: null, articleIds: [], usedCompanyRule: false };
  expect(readAnswer({ ...said, answered: false }, [])).toMatchObject({ answered: false, text: "" });
  expect(readAnswer({ ...said, answered: true }, [])).toBeNull();
});
