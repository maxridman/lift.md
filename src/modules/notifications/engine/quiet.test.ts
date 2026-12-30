import { describe, expect, it } from "vitest";

import { fitsBurst, isQuiet, quietUntil } from "./quiet";

// Chisinau is UTC+2 in December.
const at = (iso: string) => new Date(iso);
const NIGHT = { quietEnabled: true, quietFrom: 20 * 60, quietTo: 8 * 60 };

describe("quiet hours (ADR-097)", () => {
  it("holds a notice written at 22:00 Chisinau until 08:00 the next morning", () => {
    expect(quietUntil(NIGHT, at("2026-12-19T20:00:00Z"))?.toISOString()).toBe(
      "2026-12-20T06:00:00.000Z",
    );
  });

  it("holds a notice written at 03:15 until 08:00 the same day", () => {
    expect(quietUntil(NIGHT, at("2026-12-20T01:15:00Z"))?.toISOString()).toBe(
      "2026-12-20T06:00:00.000Z",
    );
  });

  it("sends at once during the day, and at 08:00 sharp", () => {
    expect(quietUntil(NIGHT, at("2026-12-20T10:00:00Z"))).toBeNull();
    expect(isQuiet(NIGHT, at("2026-12-20T06:00:00Z"))).toBe(false);
    expect(isQuiet(NIGHT, at("2026-12-20T05:59:00Z"))).toBe(true);
    expect(isQuiet(NIGHT, at("2026-12-19T18:00:00Z"))).toBe(true);
  });

  it("follows the person's own hours, also within one day and at half hours", () => {
    const lunch = { quietEnabled: true, quietFrom: 13 * 60, quietTo: 14 * 60 + 30 };
    expect(quietUntil(lunch, at("2026-12-20T11:10:00Z"))?.toISOString()).toBe(
      "2026-12-20T12:30:00.000Z",
    );
    expect(quietUntil(lunch, at("2026-12-20T12:40:00Z"))).toBeNull();
    const late = { quietEnabled: true, quietFrom: 22 * 60 + 30, quietTo: 6 * 60 + 30 };
    expect(quietUntil(late, at("2026-12-19T20:45:00Z"))?.toISOString()).toBe(
      "2026-12-20T04:30:00.000Z",
    );
  });

  it("never holds when quiet hours are off", () => {
    expect(quietUntil({ ...NIGHT, quietEnabled: false }, at("2026-12-19T22:00:00Z"))).toBeNull();
  });

  it("keeps local time across the summer change", () => {
    // 29 March 2026: Chisinau moves to UTC+3; 08:00 local is 05:00 UTC.
    expect(quietUntil(NIGHT, at("2026-03-28T21:00:00Z"))?.toISOString()).toBe(
      "2026-03-29T05:00:00.000Z",
    );
  });
});

describe("burst limit (ADR-097)", () => {
  it("lets the limit through and folds the next one", () => {
    expect(fitsBurst(5, 4)).toBe(true);
    expect(fitsBurst(5, 5)).toBe(false);
    expect(fitsBurst(3, 3)).toBe(false);
  });

  it("never folds without a limit", () => {
    expect(fitsBurst(null, 500)).toBe(true);
  });
});
