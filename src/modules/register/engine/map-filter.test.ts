import { describe, expect, it } from "vitest";

import { countByState, filterMapBuildings, nearestBuildings, pinState } from "./map-filter";

const b = (
  id: string,
  over: Partial<{ checked: boolean; locality: string; clientName: string; addressLine: string }>,
  lifts: string[],
) => ({
  id,
  checked: true,
  addressLine: "str. Ismail 5",
  locality: "Chișinău",
  clientName: "Asociația 1",
  ...over,
  elevators: lifts.map((l) => ({ id: l, code: `L-${l}` })),
});

const one = b("1", {}, ["a"]);
const two = b("2", { checked: false, locality: "Bălți", addressLine: "bd. Ștefan cel Mare 2" }, [
  "b",
]);
const three = b("3", { clientName: "Business Center SRL" }, ["c", "d"]);
const all = [one, two, three];
const stopped = new Set(["d"]);

describe("pinState", () => {
  it("is stopped when any lift is stopped, even on a pin nobody checked", () => {
    expect(pinState(three, stopped)).toBe("stopped");
    expect(pinState({ ...two, elevators: [{ id: "d", code: "L-d" }] }, stopped)).toBe("stopped");
  });

  it("is unchecked without a check, else working", () => {
    expect(pinState(two, stopped)).toBe("unchecked");
    expect(pinState(one, stopped)).toBe("working");
  });
});

describe("filterMapBuildings", () => {
  it("returns everything with no filter", () => {
    expect(filterMapBuildings(all, stopped, {})).toEqual(all);
  });

  it("filters by colour, locality and my lifts", () => {
    expect(filterMapBuildings(all, stopped, { state: "stopped" })).toEqual([three]);
    expect(filterMapBuildings(all, stopped, { locality: "Bălți" })).toEqual([two]);
    expect(filterMapBuildings(all, stopped, { elevatorIds: new Set(["a", "c"]) })).toEqual([
      one,
      three,
    ]);
  });

  it("searches address, client and lift code without diacritics or case, every word", () => {
    expect(filterMapBuildings(all, stopped, { q: "stefan" })).toEqual([two]);
    expect(filterMapBuildings(all, stopped, { q: "business L-c" })).toEqual([three]);
    expect(filterMapBuildings(all, stopped, { q: "balti ismail" })).toEqual([]);
  });
});

describe("countByState", () => {
  it("counts each colour for the legend", () => {
    expect(countByState(all, stopped)).toEqual({ working: 1, stopped: 1, unchecked: 1 });
  });
});

describe("nearestBuildings", () => {
  it("sorts by distance from the phone and keeps the closest", () => {
    const here = { lat: 47.0245, lon: 28.8323 };
    const near = { id: "near", lat: 47.0246, lon: 28.8324 };
    const mid = { id: "mid", lat: 47.03, lon: 28.84 };
    const far = { id: "far", lat: 47.76, lon: 27.93 };
    const result = nearestBuildings([far, mid, near], here, 2);
    expect(result.map((b) => b.id)).toEqual(["near", "mid"]);
    expect(result[0]!.distanceM).toBeLessThan(20);
    expect(result[1]!.distanceM).toBeGreaterThan(500);
  });
});
