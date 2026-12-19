import { describe, expect, it } from "vitest";

import { loadFixture, MATCHING } from "../../../../tests/factories/mtender";
import { suggestOutcome } from "./outcome";
import { readProcess, type TenderAward } from "./process";

const LIFTSERVICE = "1003600126117";
const OURS = "1002600012345";

function award(over: Partial<TenderAward>): TenderAward {
  return {
    id: "a",
    status: "active",
    date: null,
    supplierIdno: LIFTSERVICE,
    supplierName: "Other",
    valueBani: null,
    currency: "MDL",
    lotIds: ["lot-1"],
    ...over,
  };
}

describe("suggestOutcome", () => {
  it("reads a recorded award: won when it names us, lost when it names another company", () => {
    const { awards } = readProcess(loadFixture(MATCHING.titleOnly));
    expect(suggestOutcome({ awards, ourIdno: LIFTSERVICE, lotIds: [] })).toBe("won");
    expect(suggestOutcome({ awards, ourIdno: OURS, lotIds: [] })).toBe("lost");
  });

  it("is unknown without awards, without our IDNO, or with only unsuccessful awards", () => {
    expect(suggestOutcome({ awards: [], ourIdno: OURS, lotIds: [] })).toBe("unknown");
    expect(suggestOutcome({ awards: [award({})], ourIdno: null, lotIds: [] })).toBe("unknown");
    expect(
      suggestOutcome({ awards: [award({ status: "unsuccessful" })], ourIdno: OURS, lotIds: [] }),
    ).toBe("unknown");
  });

  it("looks only at the lots we bid on", () => {
    const awards = [
      award({ lotIds: ["lot-1"], supplierIdno: OURS }),
      award({ lotIds: ["lot-2"], supplierIdno: LIFTSERVICE }),
    ];
    expect(suggestOutcome({ awards, ourIdno: OURS, lotIds: ["lot-2"] })).toBe("lost");
    expect(suggestOutcome({ awards, ourIdno: OURS, lotIds: ["lot-1"] })).toBe("won");
    expect(suggestOutcome({ awards, ourIdno: OURS, lotIds: ["lot-3"] })).toBe("unknown");
  });

  it("counts a pending award (winner proposed) like an active one", () => {
    const awards = [award({ status: "pending", supplierIdno: OURS })];
    expect(suggestOutcome({ awards, ourIdno: OURS, lotIds: [] })).toBe("won");
  });
});
