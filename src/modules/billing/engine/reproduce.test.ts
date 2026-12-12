import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { canonicalJson } from "./canonical";
import { computeStatement, inputsHash, reviveStatementInput } from "./index";

const DIR = join(process.cwd(), "tests/golden/billing");
const inputs = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .map((f) => ({
    file: f,
    input: reviveStatementInput(
      (JSON.parse(readFileSync(join(DIR, f), "utf8")) as { input: unknown }).input,
    ),
  }));

describe("reviveStatementInput", () => {
  it.each(inputs)("turns a stored snapshot back into the same input ($file)", ({ input }) => {
    // What generation stores: canonical JSON, amounts as strings.
    const stored = JSON.parse(canonicalJson(input)) as Record<string, unknown>;
    // Approval adds the printed document next to the input.
    const revived = reviveStatementInput({ ...stored, document: { locale: "ro" } });
    expect(inputsHash(revived)).toBe(inputsHash(input));
    expect(computeStatement(revived)).toEqual(computeStatement(input));
  });

  it("turns only amount fields into bigint", () => {
    const revived = reviveStatementInput({
      contract: { number: "123", idlePolicy: { kind: "fixed_per_idle_day", perDayBani: "500" } },
      units: [{ elevatorCode: "007", monthlyFeeBani: "150000" }],
    }) as unknown as {
      contract: { number: string; idlePolicy: { perDayBani: bigint } };
      units: { elevatorCode: string; monthlyFeeBani: bigint }[];
    };
    expect(revived.contract.number).toBe("123");
    expect(revived.contract.idlePolicy.perDayBani).toBe(500n);
    expect(revived.units[0]).toEqual({ elevatorCode: "007", monthlyFeeBani: 150_000n });
  });

  it("refuses something that is not a stored input", () => {
    expect(() => reviveStatementInput(null)).toThrow(TypeError);
    expect(() => reviveStatementInput([])).toThrow(TypeError);
    expect(() => reviveStatementInput({ units: [{ monthlyFeeBani: "1.5" }] })).toThrow();
  });
});
