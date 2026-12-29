import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { PASSWORD_LINK_TOKEN, smsToken } from "./set-password";

describe("PASSWORD_LINK_TOKEN", () => {
  it("accepts the short token an SMS link carries", () => {
    for (let i = 0; i < 50; i += 1) expect(PASSWORD_LINK_TOKEN.test(smsToken())).toBe(true);
  });

  it("accepts a long emailed token", () => {
    expect(PASSWORD_LINK_TOKEN.test(randomBytes(24).toString("base64url"))).toBe(true);
  });

  it.each(["", "short", "a".repeat(129), "abc def ghij", "abc<script>x"])("refuses %j", (t) => {
    expect(PASSWORD_LINK_TOKEN.test(t)).toBe(false);
  });
});
