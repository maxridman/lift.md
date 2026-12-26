import { describe, expect, it } from "vitest";

import { holdsName } from "./names-in-text";

describe("holdsName", () => {
  const names = [
    "SRL „Casa Înaltă”",
    "Drive SRL",
    "Î.M. Regia Nord",
    "S.R.L. FAST AND SURE",
    "A.P.L.P. Alba 12",
  ];
  it.each([
    ["board for casa inalta, 2 pcs", true],
    ["Casa Înaltă", true],
    ["Casa Inaltavera", false],
    ["door drive 24V", false],
    ["door board", false],
    ["for Drive S.R.L.", true],
    ["SRL Drive", true],
    ["for Regia Nord", true],
    ["two pieces, Fast and Sure S.R.L.", true],
    ["for alba 12", true],
    ["fast and slow speed", false],
    ["", false],
  ])("%s: %s", (text, expected) => {
    expect(holdsName(text, names)).toBe(expected);
  });
});
