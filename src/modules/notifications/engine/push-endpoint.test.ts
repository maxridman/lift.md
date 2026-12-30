import { createECDH } from "node:crypto";

import { pushEndpointAllowed, pushKeyValid } from "./push-endpoint";

describe("pushEndpointAllowed", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QAbc",
    "https://db5p.notify.windows.com/w/?token=abc",
    "https://fcm.googleapis.com:443/wp/abc",
  ])("accepts a browser maker's push service: %s", (url) => {
    expect(pushEndpointAllowed(url)).toBe(true);
  });

  it.each([
    ["http", "http://fcm.googleapis.com/fcm/send/abc"],
    ["another port", "https://fcm.googleapis.com:8443/fcm/send/abc"],
    ["another host", "https://example.com/push"],
    ["a look-alike suffix", "https://evilpush.apple.com/x"],
    ["the service's name as a prefix", "https://fcm.googleapis.com.example.com/x"],
    ["a subdomain of an exact host", "https://x.fcm.googleapis.com/x"],
    ["credentials", "https://user:pass@fcm.googleapis.com/x"],
    ["the host as credentials", "https://fcm.googleapis.com@10.0.0.1/x"],
    ["loopback", "https://127.0.0.1/x"],
    ["a private address", "https://10.0.0.5/x"],
    ["the cloud metadata address", "https://169.254.169.254/latest"],
    ["IPv6 loopback", "https://[::1]/x"],
    ["not an address", "fcm.googleapis.com"],
    ["too long", `https://fcm.googleapis.com/${"a".repeat(1024)}`],
  ])("refuses %s", (_name, url) => {
    expect(pushEndpointAllowed(url)).toBe(false);
  });
});

describe("pushKeyValid", () => {
  it("accepts a browser's key and refuses one that is not on the curve", () => {
    expect(pushKeyValid(createECDH("prime256v1").generateKeys().toString("base64url"))).toBe(true);
    expect(pushKeyValid(`B${"A".repeat(86)}`)).toBe(false);
  });
});
