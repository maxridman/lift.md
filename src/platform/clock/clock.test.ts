import { fixedClock, systemClock } from "./clock";

describe("clocks", () => {
  it("the system clock reads real time", () => {
    const before = Date.now();
    const now = systemClock.now().getTime();
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });

  it("a fixed clock stays put until advanced, and hands out copies", () => {
    const clock = fixedClock("2027-03-01T00:00:00Z");
    const first = clock.now();
    first.setFullYear(1999);
    expect(clock.now().toISOString()).toBe("2027-03-01T00:00:00.000Z");
    clock.advance(90_000);
    expect(clock.now().toISOString()).toBe("2027-03-01T00:01:30.000Z");
  });
});
