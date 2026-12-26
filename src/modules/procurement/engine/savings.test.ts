import fc from "fast-check";
import { expect, it } from "vitest";

import { type ReferencePrice, savingOf } from "./savings";

const at = (perUnitBani: bigint, kind: ReferencePrice["kind"] = "local"): ReferencePrice => ({
  kind,
  perUnitBani,
  seller: "x",
  day: null,
});

it("holds what was paid against the last order, before any local quote", () => {
  expect(
    savingOf({
      neededMilli: 2000n,
      costBani: 150_00n,
      previous: at(100_00n, "previous"),
      local: [at(300_00n)],
    }),
  ).toMatchObject({ reference: { kind: "previous" }, referenceBani: 200_00n, savedBani: 50_00n });
});

it("takes the cheapest local quote, and counts pieces nobody needed as cost", () => {
  // Ten bought for 200 lei because the seller sells no fewer; one was needed.
  expect(
    savingOf({
      neededMilli: 1000n,
      costBani: 200_00n,
      previous: null,
      local: [at(180_00n), at(150_00n)],
    }),
  ).toMatchObject({ referenceBani: 150_00n, savedBani: -50_00n });
});

it("shows no saving without a reference or with an unknown cost", () => {
  expect(savingOf({ neededMilli: 1000n, costBani: 1n, previous: null, local: [] })).toEqual({
    counted: false,
    reason: "no_reference",
  });
  expect(savingOf({ neededMilli: 1000n, costBani: null, previous: at(5n), local: [] })).toEqual({
    counted: false,
    reason: "cost_unknown",
  });
});

it("always adds up", () => {
  const amount = fc.bigInt({ min: 0n, max: 10n ** 12n });
  fc.assert(
    fc.property(amount, amount, fc.bigInt({ min: 1n, max: 10n ** 9n }), (cost, unit, need) => {
      const s = savingOf({ neededMilli: need, costBani: cost, previous: at(unit), local: [] });
      expect(s.counted && s.savedBani + cost === s.referenceBani).toBe(true);
    }),
  );
});
