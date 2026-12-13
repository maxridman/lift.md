import { describe, expect, it } from "vitest";

import { systemActor, type UserActor } from "@/platform/actor";

import { createRateLimiter, takeSearch } from "./rate-limit";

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

describe("takeSearch", () => {
  it("gives each user 30 searches a minute, shared by every search box", () => {
    const user = {
      kind: "user",
      userId: "0194f1c2-0000-7000-8000-0000000000aa",
      role: "office",
      permissions: new Set(),
      requestId: "r",
    } as unknown as UserActor;
    const waits = Array.from({ length: 30 }, () => takeSearch(user));
    expect(waits.every((w) => w === 0)).toBe(true);
    expect(takeSearch(user)).toBeGreaterThan(0);
    // Another actor has its own bucket.
    expect(takeSearch(systemActor("cli:test", [], { requestId: "r" }))).toBe(0);
  });
});
