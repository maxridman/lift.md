import { describe, expect, it } from "vitest";

import { submitSuggestionSchema } from "./schemas";

const base = { kind: "change", title: "Show the phone", proposalText: "On the card." } as const;

describe("submitSuggestionSchema", () => {
  it("keeps a window path of this CRM, route patterns included", () => {
    expect(
      submitSuggestionSchema.safeParse({ ...base, pagePath: "/servicing/board" }).success,
    ).toBe(true);
    expect(
      submitSuggestionSchema.safeParse({ ...base, pagePath: "/register/elevators/[id]" }).success,
    ).toBe(true);
  });

  it("refuses a path that leaves the CRM", () => {
    for (const pagePath of [
      "//intranet",
      "//localhost/x",
      "https://x.md",
      "javascript:alert(1)",
      "servicing",
    ]) {
      expect(submitSuggestionSchema.safeParse({ ...base, pagePath }).success).toBe(false);
    }
  });

  it("asks an error report to say what happened", () => {
    const bug = { ...base, kind: "bug" } as const;
    const missing = submitSuggestionSchema.safeParse(bug);
    expect(missing.success).toBe(false);
    expect(missing.error?.issues[0]?.path).toEqual(["currentText"]);
    expect(
      submitSuggestionSchema.safeParse({ ...bug, currentText: "The total shows 0" }).success,
    ).toBe(true);
    // Other kinds may leave "how it works now" empty.
    expect(submitSuggestionSchema.safeParse(base).success).toBe(true);
  });
});
