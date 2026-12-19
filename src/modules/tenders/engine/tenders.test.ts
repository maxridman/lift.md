import { describe, expect, it } from "vitest";

import { daysUntil } from "./tenders";

describe("daysUntil", () => {
  const now = new Date("2026-12-19T21:30:00Z"); // 23:30 in Chisinau, 19 December

  it("counts calendar days in Chisinau, not 24-hour blocks", () => {
    expect(daysUntil(new Date("2026-12-19T22:30:00Z"), now)).toBe(1); // 00:30 on the 20th
    expect(daysUntil(new Date("2026-12-20T07:00:00Z"), now)).toBe(1);
    expect(daysUntil(new Date("2026-12-19T21:45:00Z"), now)).toBe(0);
    expect(daysUntil(new Date("2026-12-22T08:00:00Z"), now)).toBe(3);
    expect(daysUntil(new Date("2026-12-18T08:00:00Z"), now)).toBe(-1);
  });

  it("stays whole across the summer time change", () => {
    expect(daysUntil(new Date("2027-03-29T09:00:00Z"), new Date("2027-03-27T09:00:00Z"))).toBe(2);
  });
});
