import { describe, expect, it } from "vitest";

import { decodeTaskPress, longId, shortId } from "./mentions";

const TASK = "01a28852-5c0a-7029-8ce1-59740aa78afb";
const USER = "01a28852-5c0d-7720-9027-1dff9e24db93";

describe("task button data (bot v2, ADR-093)", () => {
  it("round-trips a uuid through 22 url-safe characters", () => {
    expect(shortId(TASK)).toHaveLength(22);
    expect(longId(shortId(TASK))).toBe(TASK);
    expect(longId("short")).toBeNull();
    expect(longId("!".repeat(22))).toBeNull();
  });

  it("decodes each button and keeps the pick within Telegram's 64 bytes", () => {
    expect(decodeTaskPress(`tk:${TASK}`)).toEqual({ kind: "done", taskId: TASK });
    expect(decodeTaskPress(`tw:${TASK}`)).toEqual({ kind: "start", taskId: TASK });
    expect(decodeTaskPress(`tr:${TASK}`)).toEqual({ kind: "reassign", taskId: TASK, page: 0 });
    expect(decodeTaskPress(`tr:${TASK}:2`)).toEqual({ kind: "reassign", taskId: TASK, page: 2 });
    const pick = `ta:${shortId(TASK)}:${shortId(USER)}`;
    expect(pick.length).toBeLessThanOrEqual(64);
    expect(decodeTaskPress(pick)).toEqual({ kind: "assign", taskId: TASK, userId: USER });
  });

  it("refuses malformed data", () => {
    for (const data of [
      undefined,
      "",
      `tw:${TASK}x`,
      `tr:${TASK}:123`,
      `ta:${shortId(TASK)}`,
      `ta:${shortId(TASK)}:${shortId(USER)}:x`,
      `tx:${TASK}`,
    ]) {
      expect(decodeTaskPress(data)).toBeNull();
    }
  });
});
