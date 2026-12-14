import { describe, expect, it } from "vitest";

import { basicCredentials, clientIp, firstMessage, OPEN_RAW, RAW_CHANNEL } from "./protocol";

const basic = (text: string) => `Basic ${Buffer.from(text).toString("base64")}`;

describe("Weblink protocol helpers", () => {
  it("reads Basic credentials: serial and secret", () => {
    expect(basicCredentials(basic("52J1:s3cret:with:colons"))).toEqual({
      serial: "52J1",
      secret: "s3cret:with:colons",
    });
    expect(basicCredentials(undefined)).toBeNull();
    expect(basicCredentials("Bearer abc")).toBeNull();
    expect(basicCredentials(basic("no-colon"))).toBeNull();
    expect(basicCredentials(`Basic ${"x".repeat(600)}`)).toBeNull();
  });

  it("takes the proxy's X-Real-IP, else the socket address", () => {
    expect(clientIp({ "x-real-ip": "203.0.113.9" }, "10.0.0.1")).toBe("203.0.113.9");
    expect(clientIp({}, "10.0.0.1")).toBe("10.0.0.1");
    expect(clientIp({ "x-real-ip": ["a", "b"] }, undefined)).toBe("unknown");
  });

  it("tells the raw channel's opening message from the main channel's discovery", () => {
    expect(
      firstMessage(
        JSON.stringify({ channel_name: RAW_CHANNEL, unique_id: "52J1", channel_id: "7" }),
      ),
    ).toEqual({ kind: "raw", serial: "52J1" });
    expect(firstMessage(JSON.stringify({ discovery_b64: "AAAA" }))).toEqual({ kind: "main" });
    expect(firstMessage("not json")).toEqual({ kind: "main" });
    expect(firstMessage(JSON.stringify({ channel_name: "v1.config.zebra.com" }))).toEqual({
      kind: "main",
    });
  });

  it("asks the printer to open its raw channel", () => {
    expect(JSON.parse(OPEN_RAW.toString("utf8"))).toEqual({ open: RAW_CHANNEL });
  });
});
