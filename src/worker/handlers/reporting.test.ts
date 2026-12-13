import { describe, expect, it } from "vitest";

import { QUEUES } from "../queues";
import { subscribersOf } from "../subscriptions";
import { REFRESH_TRIGGER_OF } from "./reporting";

describe("reporting.refresh wiring", () => {
  it("is queued by month close and reopen and by Refresh now, each with its trigger", () => {
    expect(REFRESH_TRIGGER_OF).toEqual({
      "billing.period.closed.v1": "period_closed",
      "billing.period.reopened.v1": "period_reopened",
      "reporting.refresh_requested.v1": "manual",
    });
    for (const type of Object.keys(REFRESH_TRIGGER_OF)) {
      expect(subscribersOf(type)).toEqual(["reporting.refresh"]);
    }
  });

  it("has a queue with retries and a dead letter", () => {
    expect(QUEUES.find((q) => q.name === "reporting.refresh")).toMatchObject({
      retryLimit: 2,
      deadLetter: "dead_letter",
    });
  });
});
