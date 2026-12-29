import { describe, expect, it } from "vitest";

import { toE164 } from "./phone";

describe("toE164", () => {
  it.each([
    ["+37368822822", "+37368822822"],
    ["+373 68 822 822", "+37368822822"],
    ["068822822", "+37368822822"],
    ["068 822 822", "+37368822822"],
    ["68822822", "+37368822822"],
    ["37368822822", "+37368822822"],
    ["0037368822822", "+37368822822"],
    ["(022) 21-00-00", "+37322210000"],
    ["+40 721 234 567", "+40721234567"],
    ["+373 068 822 822", "+37368822822"],
    ["+373 (0) 68 822 822", "+37368822822"],
  ] as const)("reads %s as %s", (raw, e164) => {
    expect(toE164(raw)).toBe(e164);
  });

  it.each(["", "   ", "abc", "0688", "6882282", "18822822", "00", "+0123456789", "name@lift.md"])(
    "returns null for %s",
    (raw) => {
      expect(toE164(raw)).toBeNull();
    },
  );

  it("returns null for null and undefined", () => {
    expect(toE164(null)).toBeNull();
    expect(toE164(undefined)).toBeNull();
  });
});
