import { describe, expect, it } from "vitest";

import { backupStatus, isDumpKey } from "./dumps";

const now = new Date("2026-12-20T08:00:00Z");
const obj = (key: string, at: string, size = 1000) => ({
  key,
  size,
  lastModified: new Date(at),
});

describe("isDumpKey", () => {
  it("accepts only sealed dumps under the environment's prefix", () => {
    expect(isDumpKey("dev/db/2026-12-19/lift-2026-12-19-233000.dump.sealed", "dev")).toBe(true);
    expect(isDumpKey("production/db/2026-12-19/lift-2026-12-19-233000.dump.sealed", "dev")).toBe(
      false,
    );
    expect(isDumpKey("dev/files/register/x.sealed", "dev")).toBe(false);
    expect(isDumpKey("dev/db/../files/x.dump.sealed", "dev")).toBe(false);
    expect(isDumpKey("dev/db/2026-12-19/lift.dump", "dev")).toBe(false);
  });
});

describe("backupStatus", () => {
  it("lists dumps newest first with their date, and is fresh within 26 hours", () => {
    const status = backupStatus(
      [
        obj("dev/db/2026-12-18/lift-2026-12-18-233000.dump.sealed", "2026-12-18T23:31:00Z", 900),
        obj("dev/db/2026-12-19/lift-2026-12-19-233000.dump.sealed", "2026-12-19T23:32:00Z", 950),
        obj("dev/files/register/a.sealed", "2026-12-19T23:40:00Z"),
      ],
      "dev",
      now,
    );
    expect(status.dumps.map((d) => d.date)).toEqual(["2026-12-19", "2026-12-18"]);
    expect(status.dumps[0]).toMatchObject({ size: 950 });
    expect(status.lastAt?.toISOString()).toBe("2026-12-19T23:32:00.000Z");
    expect(status.stale).toBe(false);
  });

  it("is stale when the newest dump is older than 26 hours or there is none", () => {
    const old = backupStatus(
      [obj("dev/db/2026-12-18/lift-2026-12-18-233000.dump.sealed", "2026-12-18T23:31:00Z")],
      "dev",
      now,
    );
    expect(old.stale).toBe(true);
    const none = backupStatus([], "dev", now);
    expect(none).toEqual({ dumps: [], lastAt: null, stale: true });
  });
});
