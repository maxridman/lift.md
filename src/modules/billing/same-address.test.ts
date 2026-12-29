import { describe, expect, it } from "vitest";

import { sameAddress } from "./act-edits";

const same = (a: string, b: string) =>
  sameAddress({ addressLine: a, locality: "Chișinău" }, { addressLine: b, locality: "Chisinau" });

describe("one address in two spellings", () => {
  it.each([
    ["str. Nouă 7", "Str Noua,  7"],
    ["str. Ștefan 28/2", "str. Ştefan 28 / 2"],
    ["str. Nouă 5A", "str. Nouă 5 A"],
  ])("%s is %s", (a, b) => expect(same(a, b)).toBe(true));

  it.each([
    ["str. Nouă 28/2", "str. Nouă 28"],
    ["str. Nouă 28/2", "str. Nouă 282"],
    ["str. Nouă 1 11", "str. Nouă 11 1"],
  ])("%s is not %s", (a, b) => expect(same(a, b)).toBe(false));
});
