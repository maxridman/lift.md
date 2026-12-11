import { describe, expect, it } from "vitest";

import { cn } from "./cn";

describe("cn", () => {
  it("keeps a custom font size and a colour together", () => {
    expect(cn("text-body text-text")).toBe("text-body text-text");
  });

  it("lets a later font size win over an earlier one", () => {
    expect(cn("text-body", "text-secondary")).toBe("text-secondary");
  });

  it("lets a later colour win over an earlier one", () => {
    expect(cn("text-text", "text-danger")).toBe("text-danger");
  });

  it("drops falsy values", () => {
    expect(cn("a", false, undefined, "b")).toBe("a b");
  });
});
