import { afterEach, describe, expect, it, vi } from "vitest";

import { authRequest, verifyCode } from "./auth-api";

/** The code page says from what time a rate-limited sign-in step works again. */
describe("auth-api rate limits", () => {
  afterEach(() => vi.unstubAllGlobals());

  function answer(status: number, headers: Record<string, string> = {}) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status, headers })),
    );
  }

  it("passes Better Auth's X-Retry-After on a 429", async () => {
    answer(429, { "X-Retry-After": "540" });
    expect(await authRequest("/two-factor/send-otp", {})).toEqual({
      result: "rate_limited",
      retryAfter: 540,
    });
    answer(429, { "X-Retry-After": "90" });
    expect(await verifyCode("123456", false)).toEqual({ result: "rate_limited", retryAfter: 90 });
  });

  it("leaves the time out when the header is missing or not a number", async () => {
    answer(429);
    expect(await authRequest("/two-factor/send-otp", {})).toEqual({
      result: "rate_limited",
      retryAfter: undefined,
    });
    answer(429, { "X-Retry-After": "soon" });
    expect((await verifyCode("123456", false)).retryAfter).toBeUndefined();
    answer(401);
    expect(await verifyCode("123456", false)).toEqual({ result: "invalid" });
  });
});
