import { describe, expect, it } from "vitest";

import { signedConnection } from "./upstream-auth-fake";
import { claimedEngine, verifyUpstream } from "./upstream-auth";

const URL = "wss://voice.test/call";
const now = new Date("2026-12-30T10:00:00Z");
const signer = signedConnection("seng_ro");
const header = (claims = {}, head = {}) => signer.header(URL, now, claims, head);
const check = (value: string | string[] | undefined, at = now) =>
  verifyUpstream(value, signer.engine, URL, at);
const minutes = (n: number) => new Date(now.getTime() + n * 60_000);

describe("verifyUpstream", () => {
  it("takes a connection signed for our engine and address", () => {
    expect(check(header())).toBe(true);
    expect(check(header({ aud: ["other", URL] }))).toBe(true);
    expect(claimedEngine(header())).toBe("seng_ro");
  });

  it.each([
    ["another issuer", { iss: "https://evil.example/v1/oidc/workspaces/ws_test" }],
    ["another workspace", { workspace_id: "ws_other" }],
    ["another engine", { sub: "seng_other" }],
    ["another engine id", { speech_engine_id: "seng_other" }],
    ["another address", { aud: "wss://evil.example/call" }],
    ["no expiry", { exp: undefined }],
    ["an endless expiry", { exp: "never" }],
  ])("refuses %s", (_, claims) => {
    expect(check(header(claims))).toBe(false);
  });

  it("refuses an old, a future and a not yet valid token", () => {
    expect(check(header(), minutes(10))).toBe(false);
    expect(check(header(), minutes(-10))).toBe(false);
    expect(check(header({ nbf: now.getTime() / 1000 + 600 }))).toBe(false);
  });

  it("refuses another algorithm, an unknown key and critical extensions", () => {
    expect(check(header({}, { alg: "none" }))).toBe(false);
    expect(check(header({}, { alg: "HS256" }))).toBe(false);
    expect(check(header({}, { kid: "other" }))).toBe(false);
    expect(check(header({}, { crit: ["x"] }))).toBe(false);
  });

  it("refuses a changed body, a foreign signature and malformed headers", () => {
    const [head, , tail] = header().split(".");
    const other = header({ exp: now.getTime() / 1000 + 900 }).split(".")[1];
    expect(check(`${head}.${other}.${tail}`)).toBe(false);
    expect(check(signedConnection("seng_ro").header(URL, now))).toBe(false);
    for (const bad of [undefined, "", "Bearer a.b", "Bearer a.b.c", header().slice(7)]) {
      expect(check(bad)).toBe(false);
      expect(claimedEngine(bad)).toBeNull();
    }
    expect(check([header(), header()])).toBe(false);
    // The same bytes written another way.
    expect(check(`${header()}=`)).toBe(false);
  });
});
