import { beforeEach, describe, expect, it, vi } from "vitest";

const runTenderSync = vi.fn();
const sendTenderNotices = vi.fn<
  (...args: unknown[]) => Promise<{ suggestions: number; reminders: number }>
>(async () => ({ suggestions: 2, reminders: 1 }));
const getCompanyProfile = vi.fn(async () => ({ idno: "1003600012345" }));
vi.mock("@/modules/tenders", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runTenderSync: (...args: unknown[]) => runTenderSync(...args),
  sendTenderNotices: (...args: unknown[]) => sendTenderNotices(...args),
}));
vi.mock("@/modules/billing", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getCompanyProfile: (...args: unknown[]) => getCompanyProfile(...(args as [])),
}));

import { subscribersOf } from "../subscriptions";
import { tendersSyncHandler } from "./tenders";

const NOW = new Date("2026-12-19T05:00:00Z");
const feed = { source: "mtender" } as never;
const SINCE = new Date("2026-12-18T05:00:00Z");
const done = { outcome: "done", counts: {}, cursor: "2026-12-19T04:00:00Z", since: SINCE };

describe("tenders.sync handler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("reads with our IDNO, then sends the bells for what came since the last good run", async () => {
    runTenderSync.mockResolvedValueOnce(done);
    const result = await tendersSyncHandler({} as never, { feed }, () => NOW)({ data: null });
    expect(runTenderSync.mock.calls[0]![2]).toMatchObject({ feed, ourIdno: "1003600012345" });
    expect(sendTenderNotices.mock.calls[0]![2]).toEqual({ since: SINCE, reminders: true });
    expect(result).toMatchObject({ outcome: "done", notices: { suggestions: 2, reminders: 1 } });
  });

  it("doesn't repeat reminders on Run Now", async () => {
    runTenderSync.mockResolvedValueOnce(done);
    await tendersSyncHandler(
      {} as never,
      { feed },
      () => NOW,
    )({
      data: { type: "tenders.sync_requested.v1", payload: { manual: true } },
    });
    expect(sendTenderNotices.mock.calls[0]![2]).toEqual({ since: SINCE, reminders: false });
  });

  it("sends nothing after a failed or skipped run", async () => {
    getCompanyProfile.mockResolvedValueOnce(null as never);
    runTenderSync.mockResolvedValueOnce({ outcome: "failed", counts: {}, error: "down" });
    const result = await tendersSyncHandler({} as never, { feed }, () => NOW)({});
    expect(runTenderSync.mock.calls[0]![2]).toMatchObject({ ourIdno: null });
    expect(result).toMatchObject({ outcome: "failed" });
    expect(sendTenderNotices).not.toHaveBeenCalled();
  });

  it("relays Run Now to the sync queue", () => {
    expect(subscribersOf("tenders.sync_requested.v1")).toEqual(["tenders.sync"]);
  });
});
