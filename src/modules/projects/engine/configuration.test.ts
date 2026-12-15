import { describe, expect, it } from "vitest";

import { designDone, movePermit, prepaymentGate } from "./configuration";

describe("installation design", () => {
  it("is done only when every permit is approved or cancelled", () => {
    expect(designDone([{ status: "approved" }, { status: "cancelled" }])).toEqual({ ok: true });
    expect(designDone([{ status: "approved" }, { status: "submitted" }])).toEqual({
      ok: false,
      code: "permits_open",
    });
    expect(designDone([{ status: "rejected" }])).toEqual({ ok: false, code: "permits_open" });
  });

  it("can be done with no permits left on the board", () => {
    expect(designDone([])).toEqual({ ok: true });
  });
});

describe("permit moves", () => {
  it("moves between the board columns", () => {
    expect(movePermit("to_prepare", "submitted")).toEqual({ ok: true });
    expect(movePermit("approved", "submitted")).toEqual({ ok: true });
    expect(movePermit("rejected", "to_prepare")).toEqual({ ok: true });
  });

  it("refuses a cancelled permit and a move to the same column", () => {
    expect(movePermit("cancelled", "to_prepare")).toEqual({ ok: false, code: "permit_cancelled" });
    expect(movePermit("submitted", "submitted")).toEqual({ ok: false, code: "permit_unchanged" });
  });
});

describe("prepayment gate", () => {
  const unpaid = { requiredBani: 10_000n, paidBani: 4_000n };

  it("lets a project without a prepayment through", () => {
    expect(prepaymentGate(null, {})).toEqual({ ok: true, overridden: false });
    expect(prepaymentGate({ requiredBani: 0n, paidBani: 0n }, {})).toEqual({
      ok: true,
      overridden: false,
    });
  });

  it("passes when paid in full", () => {
    expect(prepaymentGate({ requiredBani: 10_000n, paidBani: 10_000n }, {})).toEqual({
      ok: true,
      overridden: false,
    });
  });

  it("refuses an unpaid prepayment without a reason", () => {
    expect(prepaymentGate(unpaid, { mayOverride: true })).toEqual({
      ok: false,
      code: "prepayment_unpaid",
    });
  });

  it("lets the accountant through with a reason, and nobody else", () => {
    expect(prepaymentGate(unpaid, { mayOverride: true, reason: "Client paid cash" })).toEqual({
      ok: true,
      overridden: true,
    });
    expect(prepaymentGate(unpaid, { mayOverride: false, reason: "Client paid cash" })).toEqual({
      ok: false,
      code: "prepayment_override_forbidden",
    });
  });
});
