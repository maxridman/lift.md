import fc from "fast-check";

import { isUuid, newId, uuidV7Timestamp } from "./ids";

describe("newId (uuid v7)", () => {
  it("is a lower-case RFC 9562 uuid with version 7 and variant 10", () => {
    const id = newId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(isUuid(id)).toBe(true);
  });

  it("carries the creation time in its first 48 bits", () => {
    const at = new Date("2027-03-01T08:30:00.123Z");
    expect(uuidV7Timestamp(newId(at)).toISOString()).toBe(at.toISOString());
  });

  it("sorts by creation time as plain strings (index friendly)", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 47 }),
        fc.integer({ min: 1, max: 2 ** 20 }),
        (ms, gap) => newId(new Date(ms)) < newId(new Date(ms + gap)),
      ),
    );
  });

  it("is unique and monotonic within one millisecond", () => {
    const ids = Array.from({ length: 5_000 }, () => newId());
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
  });

  it("keeps an explicit earlier time exact (backfills), even after newer ids", () => {
    newId(new Date("2030-01-01T00:00:00Z"));
    const at = new Date("2027-01-01T00:00:00Z");
    expect(uuidV7Timestamp(newId(at)).toISOString()).toBe(at.toISOString());
  });

  it("rejects times outside the 48-bit range", () => {
    expect(() => newId(new Date(-1))).toThrow(RangeError);
  });
});

describe("isUuid", () => {
  it.each([
    "",
    "not-a-uuid",
    "0193F1C2-0000-7000-8000-000000000000x",
    "0193f1c2000070008000000000000000",
  ])("rejects %j", (value) => {
    expect(isUuid(value)).toBe(false);
  });

  it("accepts any version, case-insensitively", () => {
    expect(isUuid("6F9619FF-8B86-D011-B42D-00C04FC964FF")).toBe(true);
  });
});
