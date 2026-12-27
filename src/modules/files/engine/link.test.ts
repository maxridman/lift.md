import { describe, expect, it } from "vitest";

import { isLinkToken, linkExpiry, linkState, visitorAddress } from "./link";

const now = new Date("2027-03-20T10:00:00.000Z");
const later = linkExpiry(now, 7);

describe("linkState", () => {
  it("works until the very moment it expires", () => {
    const link = { expiresAt: later, closedAt: null, closedBy: null };
    expect(linkState(link, now)).toBe("active");
    expect(linkState(link, new Date(later.getTime() - 1))).toBe("active");
    expect(linkState(link, later)).toBe("expired");
  });

  it("tells a link a person closed from one that closed itself", () => {
    expect(linkState({ expiresAt: later, closedAt: now, closedBy: "ana" }, now)).toBe("closed");
    expect(linkState({ expiresAt: later, closedAt: now, closedBy: null }, now)).toBe("locked");
  });
});

describe("isLinkToken", () => {
  it("takes 43 base64url characters only", () => {
    expect(isLinkToken("a".repeat(43))).toBe(true);
    for (const bad of ["", "a".repeat(42), "a".repeat(44), `${"a".repeat(42)}/`]) {
      expect(isLinkToken(bad)).toBe(false);
    }
  });
});

describe("visitorAddress", () => {
  it.each([
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:0DB8:1:2::9", "2001:db8:1:2::/64"],
    ["2001:db8::1", "2001:db8:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    [undefined, "unknown"],
  ])("counts %s as %s", (ip, expected) => {
    expect(visitorAddress(ip)).toBe(expected);
  });
});
