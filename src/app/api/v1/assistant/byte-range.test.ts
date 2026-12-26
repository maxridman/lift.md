import { describe, expect, it } from "vitest";

import { byteRange } from "./byte-range";

describe("byteRange", () => {
  it.each([
    ["bytes=0-1", { start: 0, end: 1 }],
    ["bytes=10-", { start: 10, end: 99 }],
    ["bytes=50-500", { start: 50, end: 99 }],
    ["bytes=-20", { start: 80, end: 99 }],
    ["bytes=-500", { start: 0, end: 99 }],
    ["bytes=100-", "unsatisfiable"],
    ["bytes=-0", "unsatisfiable"],
    ["bytes=0-1,5-6", null],
    ["bytes=9-3", null],
    ["bytes=-", null],
    ["lines=0-1", null],
    [null, null],
  ])("reads %s", (header, expected) => {
    expect(byteRange(header, 100)).toEqual(expected);
  });
});
