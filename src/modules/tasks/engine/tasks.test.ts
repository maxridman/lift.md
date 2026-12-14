import { describe, expect, it } from "vitest";

import { MAX_TITLE, titleFrom } from "./tasks";

describe("titleFrom", () => {
  it("folds spaces and keeps a short text as it is", () => {
    expect(titleFrom("  schimbați\n contactorul  ", "Task")).toBe("schimbați contactorul");
  });

  it("uses the fallback for empty text", () => {
    expect(titleFrom("   ", "Photo from Mentenanță")).toBe("Photo from Mentenanță");
  });

  it("cuts a long text at a word, within the limit", () => {
    const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");
    const title = titleFrom(long, "Task");
    expect(title.length).toBeLessThanOrEqual(MAX_TITLE);
    expect(title.endsWith("…")).toBe(true);
    // The cut falls between words: the last word before "…" is whole.
    expect(title).toMatch(/ word\d+…$/);
    expect(long).toContain(title.slice(0, -1));
  });
});
