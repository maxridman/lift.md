import { describe, expect, it } from "vitest";

import { nearOfficial } from "./plausible";

describe("a bank's rate against the National Bank's", () => {
  it.each([
    ["19.9", "20.2", true],
    ["19", "21", true],
    ["18.99", "20", false],
    ["20", "21.01", false],
    ["20.2", "19.9", false],
    ["20.1234567", "20.2", false],
    ["1.862", "1.886", false],
    ["0", "20", false],
    ["x", "20", false],
  ])("%s / %s at 20: %s", (buy, sell, near) => {
    expect(nearOfficial({ buy, sell }, "20.000000")).toBe(near);
  });

  it("refuses when the official rate can't be read", () => {
    expect(nearOfficial({ buy: "20", sell: "20" }, "")).toBe(false);
  });
});
