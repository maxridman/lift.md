import fc from "fast-check";

import type { TgMessage } from "../schemas";
import {
  BURST_MS,
  burstRoot,
  buttonLabel,
  type Choice,
  decodeChoice,
  encodeChoice,
  kindOf,
  mediaOf,
  qrTokenIn,
  worthAsking,
} from "./target";

const base: TgMessage = { message_id: 1, date: 1, chat: { id: 1, type: "private" } };
const file = (id: string, size?: number) => ({
  file_id: id,
  file_unique_id: `u${id}`,
  file_size: size,
});

describe("target rules", () => {
  it("knows the kind and file of a message", () => {
    expect(kindOf({ ...base, text: "hi" })).toBe("text");
    expect(kindOf(base)).toBeNull();
    const photo = {
      ...base,
      photo: [
        { ...file("s", 10), width: 90, height: 90 },
        { ...file("l", 900), width: 1280, height: 960 },
      ],
    };
    expect(kindOf(photo)).toBe("photo");
    expect(mediaOf(photo)).toEqual({
      kind: "photo",
      fileId: "l",
      fileUniqueId: "ul",
      sizeBytes: 900,
    });
    expect(mediaOf({ ...base, voice: file("v") })).toMatchObject({
      kind: "voice",
      sizeBytes: null,
    });
    expect(mediaOf({ ...base, text: "x" })).toBeNull();
  });

  it("finds sticker tokens", () => {
    expect(qrTokenIn("https://qr.lift.md/e/abcdefghijkl2345 here")).toBe("abcdefghijkl2345");
    expect(qrTokenIn("/e/abcdefghijkl23456")).toBeNull();
    expect(qrTokenIn("/e/ABCDEFGHIJKL2345")).toBeNull();
  });

  it("joins albums and quick follow-ups, not later messages", () => {
    const at = new Date("2026-12-13T10:00:00Z");
    const prev = { id: "a", burstRootId: null, mediaGroupId: "g1", sentAt: at };
    expect(
      burstRoot({ mediaGroupId: "g1", sentAt: new Date(at.getTime() + 10 * BURST_MS) }, prev),
    ).toBe("a");
    expect(burstRoot({ mediaGroupId: null, sentAt: new Date(at.getTime() + BURST_MS) }, prev)).toBe(
      "a",
    );
    expect(
      burstRoot({ mediaGroupId: null, sentAt: new Date(at.getTime() + BURST_MS + 1) }, prev),
    ).toBeNull();
    expect(burstRoot({ mediaGroupId: null, sentAt: at }, { ...prev, burstRootId: "r" })).toBe("r");
    expect(burstRoot({ mediaGroupId: null, sentAt: at }, undefined)).toBeNull();
  });

  it("a burst never reaches back past the window (property)", () => {
    fc.assert(
      fc.property(fc.integer({ min: BURST_MS + 1, max: 10 * BURST_MS }), (gap) => {
        const at = new Date("2026-12-13T10:00:00Z");
        return (
          burstRoot(
            { mediaGroupId: null, sentAt: new Date(at.getTime() + gap) },
            { id: "a", burstRootId: null, mediaGroupId: null, sentAt: at },
          ) === null
        );
      }),
    );
  });

  it("asks about media always and about text only when it reads like a report", () => {
    expect(worthAsking("photo", "", false)).toBe(true);
    expect(worthAsking("text", "ok", false)).toBe(false);
    expect(worthAsking("text", "ok", true)).toBe(true);
    expect(worthAsking("text", "usa nu se inchide la etajul 4", false)).toBe(true);
  });

  it("round-trips button data within 64 bytes", () => {
    const choices: Choice[] = [
      { kind: "option", index: 0 },
      { kind: "option", index: 9 },
      { kind: "other" },
      { kind: "not_lift" },
      { kind: "lift" },
      { kind: "general" },
    ];
    for (const c of choices) {
      expect(decodeChoice(encodeChoice(c))).toEqual(c);
      expect(Buffer.byteLength(encodeChoice(c))).toBeLessThanOrEqual(64);
    }
    expect(decodeChoice("t:10")).toBeNull();
    expect(decodeChoice("x")).toBeNull();
    expect(decodeChoice(undefined)).toBeNull();
    expect(buttonLabel("x".repeat(100))).toHaveLength(60);
  });
});
