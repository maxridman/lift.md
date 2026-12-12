import { describe, expect, it } from "vitest";

import { canExport, canSend } from "./outgoing";

const base = { status: "approved", lines: 2, submission: null };

describe("outgoing invoices", () => {
  it("sends and exports a fresh approved invoice with lines", () => {
    expect(canSend(base)).toBe(true);
    expect(canExport(base)).toBe(true);
  });

  it("refuses drafts, empty invoices and uploads in progress", () => {
    expect(canSend({ ...base, status: "draft" })).toBe(false);
    expect(canSend({ ...base, lines: 0 })).toBe(false);
    expect(canSend({ ...base, submission: { state: "unknown", postedUnconfirmed: true } })).toBe(
      false,
    );
  });

  it("retries a refused upload either way", () => {
    const refused = { ...base, submission: { state: "failed", postedUnconfirmed: false } };
    expect(canSend(refused)).toBe(true);
    expect(canExport(refused)).toBe(true);
  });

  it("never exports after a post without a definite answer (the draft may exist)", () => {
    const unsure = { ...base, submission: { state: "failed", postedUnconfirmed: true } };
    expect(canSend(unsure)).toBe(true);
    expect(canExport(unsure)).toBe(false);
  });
});
