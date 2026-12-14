import { describe, expect, it } from "vitest";

import { isHelpQuestion } from "./help";

describe("isHelpQuestion", () => {
  it("hears Max's own questions from the private chat (2026-12-14)", () => {
    expect(isHelpQuestion("Как ее исправить ?")).toBe(true);
    expect(isHelpQuestion("?")).toBe(true);
    expect(isHelpQuestion("Что значит ждут офиса?")).toBe(true);
  });

  it("hears the same in Romanian and English", () => {
    expect(isHelpQuestion("Cum corectez?")).toBe(true);
    expect(isHelpQuestion("cum șterg o problemă")).toBe(true);
    expect(isHelpQuestion("ce înseamnă asta")).toBe(true);
    expect(isHelpQuestion("how do I fix it")).toBe(true);
    expect(isHelpQuestion("help")).toBe(true);
  });

  it("leaves reports alone: a lift code, a long text, no question", () => {
    expect(isHelpQuestion("L-000123 как исправить дверь?")).toBe(false);
    expect(isHelpQuestion("lift stationeaza, contactor ars")).toBe(false);
    expect(isHelpQuestion(`как исправить ${"дверь ".repeat(20)}`)).toBe(false);
    expect(isHelpQuestion("как дела")).toBe(false);
    expect(isHelpQuestion("cum am facut revizia")).toBe(false);
    expect(isHelpQuestion("cum e usa")).toBe(false);
    expect(isHelpQuestion("")).toBe(false);
    expect(isHelpQuestion(null)).toBe(false);
  });
});
