import { describe, expect, it } from "vitest";

import { defaultBillingExclusion, IDLE_REASON_KIND, idleReasonKind } from "./reason-kind";
import { IDLE_REASONS, recordIdlePeriodSchema } from "./schemas";

const ELEVATOR = "0193f1c2-0000-7000-8000-0000000000e1";

describe("idleReasonKind (Elevator Board, Max 2026-12-14)", () => {
  it("calls a breakdown or waiting for parts 'broken' (red)", () => {
    expect(idleReasonKind("breakdown")).toBe("broken");
    expect(idleReasonKind("awaiting_parts")).toBe("broken");
  });

  it("calls every other reason 'other' (orange: no power or another problem)", () => {
    for (const r of [
      "client_request",
      "power_outage",
      "modernisation",
      "inspection",
      "other",
    ] as const)
      expect(idleReasonKind(r)).toBe("other");
  });

  it("classifies every reason the database accepts", () => {
    expect(Object.keys(IDLE_REASON_KIND).sort()).toEqual([...IDLE_REASONS].sort());
  });

  it("excludes broken stops from billing by default and keeps other stops billed", () => {
    expect(defaultBillingExclusion("breakdown")).toBe(true);
    expect(defaultBillingExclusion("power_outage")).toBe(false);
  });
});

describe("recordIdlePeriodSchema affectsFee", () => {
  const base = { elevatorId: ELEVATOR, from: "2026-12-14", reason: "power_outage" } as const;

  it("leaves affectsFee unset when the caller omits it, so the service picks it from the kind", () => {
    expect(recordIdlePeriodSchema.parse(base).affectsFee).toBeUndefined();
  });

  it("keeps an explicit choice", () => {
    expect(recordIdlePeriodSchema.parse({ ...base, affectsFee: true }).affectsFee).toBe(true);
  });
});
