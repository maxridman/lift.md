import { describe, expect, it } from "vitest";

import { type CardFacts, chisinauTime, renderCard } from "./card";

const texts = {
  stopped: (from: string) => `Out of Service since ${from}`,
  stoppedConfirmed: (from: string) => `Out of Service since ${from} (confirmed)`,
  stoppedOther: (from: string) => `No power / other since ${from}`,
  stoppedOtherConfirmed: (from: string) => `No power / other since ${from} (confirmed)`,
  inService: "In service",
  kind: (kind: string) => ({ idle_start: "stopped", part: "part", visit: "visit" })[kind] ?? kind,
  pending: "sent to the office",
  recorded: "recorded in the CRM",
  confirmed: "confirmed by the office",
  rejected: (reason: string) => `not accepted: ${reason}`,
  photos: (n: number) => `${n} photos`,
  updated: (time: string) => `Updated ${time}`,
  closed: (time: string) => `Closed ${time}`,
};

const facts = (over: Partial<CardFacts> = {}): CardFacts => ({
  lift: "L-000018 · Dacia 8, sc. 1",
  stop: null,
  items: [],
  photos: 0,
  updatedAt: new Date("2026-12-14T09:05:00Z"),
  closedAt: null,
  ...over,
});

describe("renderCard", () => {
  it("shows the lift, its status and when it was updated", () => {
    expect(renderCard(facts(), texts)).toBe(
      "🛗 L-000018 · Dacia 8, sc. 1\n🟢 In service\n\nUpdated 11:05",
    );
  });

  it("lists what the visit asked for, with the office's decisions, and the photos", () => {
    const text = renderCard(
      facts({
        stop: { from: "2026-12-14", status: "reported" },
        items: [
          { kind: "idle_start", detail: "winch burnt", status: "recorded", rejectReason: null },
          { kind: "part", detail: "winch 5 kW ×1", status: "pending", rejectReason: null },
          { kind: "part", detail: "rope ×2", status: "confirmed", rejectReason: null },
          { kind: "visit", detail: null, status: "rejected", rejectReason: "already logged" },
        ],
        photos: 3,
      }),
      texts,
    );
    expect(text.split("\n")).toEqual([
      "🛗 L-000018 · Dacia 8, sc. 1",
      "🔴 Out of Service since 14.12",
      "",
      "• stopped: winch burnt — 📌 recorded in the CRM",
      "• part: winch 5 kW ×1 — 📨 sent to the office",
      "• part: rope ×2 — ☑️ confirmed by the office",
      "• visit — ❌ not accepted: already logged",
      "",
      "📷 3 photos",
      "Updated 11:05",
    ]);
  });

  it("shows a stop that is not a breakdown in orange (Max 2026-12-14)", () => {
    const text = renderCard(
      facts({ stop: { from: "2026-12-14", status: "reported", broken: false } }),
      texts,
    );
    expect(text).toContain("🟠 No power / other since 14.12");
    expect(text).not.toContain("🔴");
  });

  it("numbers the items for the lift card /problems opens, so buttons can name them", () => {
    const text = renderCard(
      facts({
        items: [
          { kind: "part", detail: "rope ×2", status: "pending", rejectReason: null },
          { kind: "visit", detail: null, status: "pending", rejectReason: null },
        ],
      }),
      texts,
      { numbered: true },
    );
    expect(text).toContain("1. part: rope ×2 — 📨 sent to the office");
    expect(text).toContain("2. visit — 📨 sent to the office");
    expect(text).not.toContain("•");
  });

  it("says when the office confirmed the stop, and when the visit was closed", () => {
    const text = renderCard(
      facts({
        stop: { from: "2026-12-01", status: "confirmed" },
        closedAt: new Date("2026-12-14T10:40:00Z"),
      }),
      texts,
    );
    expect(text).toContain("🔴 Out of Service since 01.12 (confirmed)");
    expect(text).toContain("✔️ Closed 12:40");
    expect(text).not.toContain("Updated");
  });

  it("keeps the newest items when a long day doesn't fit one Telegram message", () => {
    const items = Array.from({ length: 60 }, (_, i) => ({
      kind: "other",
      detail: `${i} ${"x".repeat(150)}`,
      status: "pending" as const,
      rejectReason: null,
    }));
    const text = renderCard(facts({ items }), texts);
    expect(text.length).toBeLessThanOrEqual(4096);
    expect(text).toContain("… +");
    expect(text).toContain("• other: 59 x");
    expect(text).not.toContain("• other: 0 x");
  });

  it("flattens and shortens what was said", () => {
    const text = renderCard(
      facts({
        items: [
          {
            kind: "other",
            detail: `a\n\nb ${"y".repeat(300)}`,
            status: "pending",
            rejectReason: null,
          },
        ],
      }),
      texts,
    );
    const line = text.split("\n").find((l) => l.startsWith("• "))!;
    expect(line.startsWith("• other: a b y")).toBe(true);
    expect(line).toContain("…");
  });
});

describe("chisinauTime", () => {
  it("is the hour and minute in Chisinau, summer and winter", () => {
    expect(chisinauTime(new Date("2026-12-14T22:30:00Z"))).toBe("00:30");
    expect(chisinauTime(new Date("2026-07-14T22:30:00Z"))).toBe("01:30");
  });
});
