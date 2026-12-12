import { describe, expect, it } from "vitest";

import { clientIp } from "./client-ip";

describe("clientIp", () => {
  it("takes the first address of X-Forwarded-For behind Caddy", () => {
    const h = new Headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.2", "x-real-ip": "1.1.1.1" });
    expect(clientIp(h, "x-forwarded-for")).toBe("203.0.113.7");
  });

  it("takes X-Real-IP behind Railway's edge and ignores a client-sent X-Forwarded-For", () => {
    const h = new Headers({ "x-forwarded-for": "6.6.6.6", "x-real-ip": "198.51.100.4" });
    expect(clientIp(h, "x-real-ip")).toBe("198.51.100.4");
  });

  it("answers undefined for a missing, empty or malformed address", () => {
    expect(clientIp(new Headers(), "x-real-ip")).toBeUndefined();
    expect(clientIp(new Headers({ "x-real-ip": " " }), "x-real-ip")).toBeUndefined();
    expect(clientIp(new Headers({ "x-real-ip": "<script>" }), "x-real-ip")).toBeUndefined();
    expect(clientIp(new Headers({ "x-real-ip": "1".repeat(100) }), "x-real-ip")).toBeUndefined();
  });

  it("accepts IPv6", () => {
    expect(clientIp(new Headers({ "x-real-ip": "2001:db8::1" }), "x-real-ip")).toBe("2001:db8::1");
  });
});
