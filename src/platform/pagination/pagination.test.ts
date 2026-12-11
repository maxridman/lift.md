import { describe, expect, it } from "vitest";
import { decodeCursor, encodeCursor } from "./pagination";

describe("keyset cursor", () => {
  it("round-trips the last sort key and id", () => {
    const c = encodeCursor({ k: ["Apă Termo", 1200], id: "0193-abc" });
    expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(c)).toEqual({ k: ["Apă Termo", 1200], id: "0193-abc" });
  });

  it("returns null for malformed or oversized cursors", () => {
    expect(decodeCursor("not base64 !")).toBeNull();
    expect(decodeCursor(Buffer.from('{"k":1}').toString("base64url"))).toBeNull();
    expect(decodeCursor(Buffer.from("[1,2]").toString("base64url"))).toBeNull();
    expect(decodeCursor("A".repeat(2000))).toBeNull();
    expect(decodeCursor(null)).toBeNull();
  });
});
