import { describe, expect, it } from "vitest";

import { reminderDue } from "./settings";

describe("reminderDue", () => {
  it("sends 3, 1 and 0 days before, each once", () => {
    expect(reminderDue(5, null)).toBeNull();
    expect(reminderDue(3, null)).toBe(3);
    expect(reminderDue(3, 3)).toBeNull();
    expect(reminderDue(2, 3)).toBeNull();
    expect(reminderDue(1, 3)).toBe(1);
    expect(reminderDue(0, 1)).toBe(0);
    expect(reminderDue(0, 0)).toBeNull();
  });

  it("catches up after a missed day with the nearest step only", () => {
    expect(reminderDue(2, null)).toBe(3);
    expect(reminderDue(0, 3)).toBe(0);
  });
});
