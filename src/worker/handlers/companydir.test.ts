import { describe, expect, it, vi } from "vitest";

vi.mock("@/modules/companydir", () => ({
  SYNC_REQUESTED: "companydir.sync_requested.v1",
  syncFromSource: vi.fn(async (_db: unknown, ctx: { name: string; onBehalfOf?: string }) => ({
    snapshotId: null,
    outcome: "unchanged",
    actor: ctx.name,
    onBehalfOf: ctx.onBehalfOf,
  })),
}));

import { subscribersOf } from "../subscriptions";
import { companydirSyncHandler, isBillingClose } from "./companydir";

const at = (iso: string) => () => new Date(iso);

describe("companydir.sync handler", () => {
  it("treats days 1 to 3 in Chisinau as billing close", () => {
    expect(isBillingClose(new Date("2026-12-03T22:30:00Z"))).toBe(false); // 4 Dec, 00:30 local
    expect(isBillingClose(new Date("2026-12-03T20:00:00Z"))).toBe(true);
    expect(isBillingClose(new Date("2026-11-30T22:30:00Z"))).toBe(true); // 1 Dec local
    expect(isBillingClose(new Date("2026-12-15T06:00:00Z"))).toBe(false);
  });

  it("skips the scheduled run during billing close but not a manual one", async () => {
    const handler = companydirSyncHandler({} as never, {} as never, at("2026-12-02T06:00:00Z"));
    expect(await handler({ data: null })).toEqual({ outcome: "skipped" });
    expect(await handler({ data: { manual: true, requestedBy: "u1" } })).toMatchObject({
      outcome: "unchanged",
      actor: "worker:companydir",
      onBehalfOf: "u1",
    });
  });

  it("relays the manual request to the sync queue", () => {
    expect(subscribersOf("companydir.sync_requested.v1")).toEqual(["companydir.sync"]);
  });

  it("runs the outbox request of an admin on any day, on their behalf", async () => {
    const handler = companydirSyncHandler({} as never, {} as never, at("2026-12-02T06:00:00Z"));
    const job = {
      data: {
        eventId: "e1",
        type: "companydir.sync_requested.v1",
        payload: { manual: true, requestedBy: "u2" },
      },
    };
    expect(await handler(job)).toMatchObject({ outcome: "unchanged", onBehalfOf: "u2" });
  });

  it("runs on other days as the worker", async () => {
    const handler = companydirSyncHandler({} as never, {} as never, at("2026-12-15T04:00:00Z"));
    expect(await handler({})).toMatchObject({ outcome: "unchanged", onBehalfOf: undefined });
  });
});
