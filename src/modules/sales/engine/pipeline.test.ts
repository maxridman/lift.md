import { describe, expect, it } from "vitest";

import {
  checkLose,
  checkMove,
  checkQualify,
  isOpen,
  needsClient,
  OPEN_STAGES,
  OPPORTUNITY_STAGES,
  reopenTo,
} from "./pipeline";

describe("sales pipeline", () => {
  const lead = { stage: "lead" as const, hasClient: false, hasSpec: false };
  const qualified = { stage: "qualified" as const, hasClient: true, hasSpec: true };

  it("lists the board columns in order and the open ones", () => {
    expect(OPPORTUNITY_STAGES).toEqual([
      "lead",
      "qualified",
      "specification",
      "offer",
      "won",
      "lost",
    ]);
    expect(OPEN_STAGES.every(isOpen)).toBe(true);
    expect(isOpen("won")).toBe(false);
    expect(isOpen("lost")).toBe(false);
  });

  it("needs a client in Qualified, Specification and Won; an offer may go to a prospect", () => {
    expect(OPPORTUNITY_STAGES.filter(needsClient)).toEqual(["qualified", "specification", "won"]);
  });

  it("moves between open columns, both ways, when the client is known", () => {
    expect(checkMove(qualified, "qualified", "offer")).toEqual({ ok: true });
    expect(checkMove({ ...qualified, stage: "offer" }, "offer", "lead")).toEqual({ ok: true });
    expect(checkMove(lead, "lead", "lead")).toEqual({ ok: true });
  });

  it("needs the client's elevator specification to enter Offer (CRM revision 2)", () => {
    const noSpec = { ...qualified, hasSpec: false };
    expect(checkMove(noSpec, "qualified", "offer")).toEqual({ ok: false, code: "spec_required" });
    expect(checkMove(noSpec, "qualified", "specification")).toEqual({ ok: true });
    // Already in Offer: reordering the column is not a new entry.
    expect(checkMove({ ...noSpec, stage: "offer" }, "offer", "offer")).toEqual({ ok: true });
  });

  it("refuses a lead without a client past Lead", () => {
    expect(checkMove(lead, "lead", "qualified")).toEqual({ ok: false, code: "client_required" });
    expect(checkMove(lead, "lead", "specification")).toEqual({
      ok: false,
      code: "client_required",
    });
    // A prospect's lead may go to Offer once it has a specification (ADR-082).
    expect(checkMove({ ...lead, hasSpec: true }, "lead", "offer")).toEqual({ ok: true });
  });

  it("never moves to Won or Lost by hand", () => {
    expect(checkMove(qualified, "qualified", "won")).toEqual({
      ok: false,
      code: "won_by_approval",
    });
    expect(checkMove(qualified, "qualified", "lost")).toEqual({
      ok: false,
      code: "lost_needs_reason",
    });
  });

  it("refuses a stale board and a closed opportunity", () => {
    expect(checkMove(qualified, "lead", "offer")).toEqual({ ok: false, code: "stage_changed" });
    expect(checkMove({ stage: "won", hasClient: true, hasSpec: true }, "won", "offer")).toEqual({
      ok: false,
      code: "opportunity_closed",
    });
    expect(checkMove({ stage: "lost", hasClient: true, hasSpec: true }, "lost", "lead")).toEqual({
      ok: false,
      code: "opportunity_closed",
    });
  });

  it("loses only open opportunities", () => {
    for (const s of OPEN_STAGES) expect(checkLose(s)).toEqual({ ok: true });
    expect(checkLose("won")).toEqual({ ok: false, code: "opportunity_closed" });
    expect(checkLose("lost")).toEqual({ ok: false, code: "opportunity_closed" });
  });

  it("reopens a lost opportunity to Qualified with a client, else Lead", () => {
    expect(reopenTo({ stage: "lost", hasClient: true })).toEqual({ ok: true, stage: "qualified" });
    expect(reopenTo({ stage: "lost", hasClient: false })).toEqual({ ok: true, stage: "lead" });
    expect(reopenTo(qualified)).toEqual({ ok: false, code: "not_lost" });
  });

  it("qualifies a lead, or a prospect's offer in place", () => {
    expect(checkQualify({ stage: "lead", hasClient: false })).toEqual({
      ok: true,
      stage: "qualified",
    });
    expect(checkQualify({ stage: "offer", hasClient: false })).toEqual({
      ok: true,
      stage: "offer",
    });
    expect(checkQualify({ stage: "offer", hasClient: true })).toEqual({
      ok: false,
      code: "not_a_lead",
    });
    expect(checkQualify({ stage: "qualified", hasClient: true })).toEqual({
      ok: false,
      code: "not_a_lead",
    });
  });
});
