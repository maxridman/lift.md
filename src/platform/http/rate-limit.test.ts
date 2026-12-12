import { describe, expect, it } from "vitest";

import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter (token bucket)", () => {
  it("allows a burst up to the capacity, then refuses with the seconds to wait", () => {
    let now = 0;
    const limiter = createRateLimiter({ perMinute: 3, now: () => now });
    expect([limiter.take("a"), limiter.take("a"), limiter.take("a")]).toEqual([0, 0, 0]);
    expect(limiter.take("a")).toBe(20);
    expect(limiter.take("b")).toBe(0);
    now = 20_000;
    expect(limiter.take("a")).toBe(0);
    expect(limiter.take("a")).toBe(20);
  });

  it("refills to the capacity at most and forgets idle keys", () => {
    let now = 0;
    const limiter = createRateLimiter({ perMinute: 2, now: () => now, maxKeys: 2 });
    limiter.take("a");
    now = 10 * 60_000;
    expect([limiter.take("a"), limiter.take("a"), limiter.take("a")]).toEqual([0, 0, 30]);
    limiter.take("b");
    limiter.take("c");
    expect(limiter.size()).toBeLessThanOrEqual(2);
  });
});
