import { describe, expect, it, vi } from "vitest";

const runSyncJob = vi.fn(async (_db: unknown, _ctx: unknown, _deps: unknown, job: unknown) => [
  { runId: "r1", trigger: "manual", phase: "unchanged", job },
]);
vi.mock("@/modules/companydir", () => ({
  SYNC_REQUESTED: "companydir.sync_requested.v1",
  runSyncJob: (...args: [unknown, unknown, unknown, unknown]) => runSyncJob(...args),
}));

import { subscribersOf } from "../subscriptions";
import { companydirSyncHandler, isBillingClose } from "./companydir";

const at = (iso: string) => () => new Date(iso);
const deps = { source: {} as never, storage: {} as never };
const RUN = "0194f1c2-0000-7000-8000-000000000001";

describe("companydir.sync handler", () => {
  it("treats days 1 to 3 in Chisinau as billing close", () => {
    expect(isBillingClose(new Date("2026-12-03T22:30:00Z"))).toBe(false); // 4 Dec, 00:30 local
    expect(isBillingClose(new Date("2026-12-03T20:00:00Z"))).toBe(true);
    expect(isBillingClose(new Date("2026-11-30T22:30:00Z"))).toBe(true); // 1 Dec local
    expect(isBillingClose(new Date("2026-12-15T06:00:00Z"))).toBe(false);
  });

  it("skips the scheduled run during billing close but not a requested one", async () => {
    const handler = companydirSyncHandler({} as never, deps, at("2026-12-02T06:00:00Z"));
    expect(await handler({ data: null })).toEqual({ outcome: "skipped" });
    expect(runSyncJob).not.toHaveBeenCalled();
    expect(await handler({ data: { runId: RUN, manual: true } })).toMatchObject({
      runs: [{ job: { runId: RUN, scheduled: false } }],
    });
  });

  it("relays the request to the sync queue", () => {
    expect(subscribersOf("companydir.sync_requested.v1")).toEqual(["companydir.sync"]);
  });

  it("takes the run id from the outbox event", async () => {
    const handler = companydirSyncHandler({} as never, deps, at("2026-12-02T06:00:00Z"));
    const job = {
      data: {
        eventId: "e1",
        type: "companydir.sync_requested.v1",
        payload: { runId: RUN, manual: true, requestedBy: "u2" },
      },
    };
    expect(await handler(job)).toMatchObject({
      runs: [{ job: { runId: RUN, scheduled: false } }],
    });
  });

  it("runs the schedule on other days", async () => {
    const handler = companydirSyncHandler({} as never, deps, at("2026-12-15T04:00:00Z"));
    expect(await handler({})).toMatchObject({
      runs: [{ job: { runId: undefined, scheduled: true } }],
    });
  });
});
