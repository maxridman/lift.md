import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { computeStatement, type StatementInput } from "./index";

/**
 * The golden set (docs/TESTING.md section 3): tests/golden/billing/*.json,
 * each `{description, input, expected}` with amounts in bani as strings. The
 * expected values are worked out by hand (the description shows the
 * arithmetic) and signed off by the accountant; never regenerate them from
 * the engine.
 */
const DIR = join(process.cwd(), "tests/golden/billing");

/** Amount fields (`...Bani`) become bigint; everything else stays as written. */
function revive(value: unknown, key = ""): unknown {
  if (typeof value === "string" && key.endsWith("Bani")) return BigInt(value);
  if (Array.isArray(value)) return value.map((v) => revive(v));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(v, k)]));
  }
  return value;
}

interface Golden {
  description: string;
  input: unknown;
  expected: {
    lines: Record<string, string | number>[];
    netBani: string;
    vatBani: string;
    totalBani: string;
    warnings: { code: string; ref: string }[];
  };
}

const files = readdirSync(DIR)
  .filter((f) => f.endsWith(".json"))
  .sort();

describe("billing engine golden set", () => {
  it("has every case TESTING.md section 3 requires", () => {
    expect(files.length).toBeGreaterThanOrEqual(16);
  });

  it.each(files)("%s", (file) => {
    const golden = JSON.parse(readFileSync(join(DIR, file), "utf8")) as Golden;
    const result = computeStatement(revive(golden.input) as StatementInput);
    const got = result.lines.map((line) => {
      const base: Record<string, string | number> = {
        kind: line.kind,
        sourceId: line.sourceId,
        netBani: line.netBani.toString(),
        vatBani: line.vatBani.toString(),
        totalBani: line.totalBani.toString(),
      };
      if (line.calculation.kind === "service_fee") {
        base.coveredDays = line.calculation.coveredDays;
        base.idleDays = line.calculation.idleDays;
        base.billableDays = line.calculation.billableDays;
      } else {
        base.quantity = line.quantity;
        base.unitPriceBani = line.unitPriceBani.toString();
      }
      return base;
    });
    expect(got, golden.description).toEqual(golden.expected.lines);
    expect(result.netBani.toString()).toBe(golden.expected.netBani);
    expect(result.vatBani.toString()).toBe(golden.expected.vatBani);
    expect(result.totalBani.toString()).toBe(golden.expected.totalBani);
    expect(result.warnings).toEqual(golden.expected.warnings);
  });
});
