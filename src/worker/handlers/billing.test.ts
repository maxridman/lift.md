import { describe, expect, it } from "vitest";

import { REFRESH_SUBSCRIBER } from "@/modules/billing";

import { subscribersOf } from "../subscriptions";
import { affectedKey, REFRESH_EVENTS } from "./billing";

const id = "0193f1c2-0000-7000-8000-000000000001";

describe("billing input refresh", () => {
  it("subscribes to every event that can change a statement's inputs", () => {
    expect([...REFRESH_EVENTS].sort()).toEqual([
      "register.building.type_changed.v1",
      "register.contract.changed.v1",
      "register.contract.cycle_changed.v1",
      "register.contract.terminated.v1",
      "register.fee.changed.v1",
      "servicing.idle_period.changed.v1",
      "servicing.idle_period.confirmed.v1",
      "servicing.spare_part.approved.v1",
    ]);
    for (const type of REFRESH_EVENTS) expect(subscribersOf(type)).toContain(REFRESH_SUBSCRIBER);
  });

  it("maps each event to the statements it can affect, from its month on", () => {
    expect(
      affectedKey({
        type: "servicing.idle_period.changed.v1",
        payload: { elevatorId: id, from: "2026-03-11" },
      }),
    ).toEqual({ elevatorId: id, fromMonth: "2026-03-11" });
    expect(
      affectedKey({
        type: "servicing.spare_part.approved.v1",
        payload: { elevatorId: id, month: "2026-04-01" },
      }),
    ).toEqual({ elevatorId: id, fromMonth: "2026-04-01" });
    expect(
      affectedKey({
        type: "register.fee.changed.v1",
        payload: { contractId: id, fromMonth: "2026-05" },
      }),
    ).toEqual({ contractId: id, fromMonth: "2026-05-01" });
    expect(
      affectedKey({
        type: "register.contract.cycle_changed.v1",
        payload: { contractId: id, fromMonth: "2027-01" },
      }),
    ).toEqual({ contractId: id, fromMonth: "2027-01-01" });
    expect(
      affectedKey({
        type: "register.contract.terminated.v1",
        payload: { contractId: id, lastDay: "2026-06-15" },
      }),
    ).toEqual({ contractId: id, fromMonth: "2026-06-15" });
    expect(
      affectedKey({ type: "register.building.type_changed.v1", payload: { buildingId: id } }),
    ).toEqual({ buildingId: id, fromMonth: "2000-01-01" });
  });
});
