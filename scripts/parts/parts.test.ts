import { describe, expect, it } from "vitest";

import { outgoingProblems } from "../../src/modules/procurement/engine/part-search";
import { INVENTED_PARTS, REAL_PARTS } from "./parts";

describe("the part search test's parts", () => {
  it("are 30 different real numbers and a few invented ones", () => {
    const all = [...REAL_PARTS, ...INVENTED_PARTS].map((p) => p.number);
    expect(REAL_PARTS).toHaveLength(30);
    expect(new Set(all).size).toBe(all.length);
  });

  it("could all be sent from the CRM", () => {
    for (const { number, make, name } of [...REAL_PARTS, ...INVENTED_PARTS]) {
      const query = { partName: name, partNumber: number, make, model: null, note: null };
      expect(outgoingProblems(query, { liftCodes: () => [] }), number).toEqual([]);
    }
  });
});
