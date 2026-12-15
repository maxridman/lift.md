import { describe, expect, it } from "vitest";

import {
  type BoardElevator,
  type BoardStop,
  boardMonth,
  boardRows,
  filterBoard,
  groupBoard,
} from "./board";

const el = (id: string, client: string, address: string, locality = "Chișinău"): BoardElevator => ({
  id,
  code: `L-${id}`,
  entrance: "Sc. 1",
  buildingId: `b-${address}`,
  address,
  locality,
  clientId: `c-${client}`,
  clientName: client,
});
const stop = (
  elevatorId: string,
  from: string,
  until: string | null,
  reason: string,
  affectsFee: boolean,
  status: "reported" | "confirmed" = "confirmed",
): BoardStop => ({
  id: `${elevatorId}-${from}`,
  elevatorId,
  from,
  until,
  reason,
  affectsFee,
  status,
});

describe("boardMonth", () => {
  it("knows the month's length and today's day in the current month only", () => {
    expect(boardMonth("2026-12", "2026-12-14")).toEqual({
      first: "2026-12-01",
      next: "2027-01-01",
      daysInMonth: 31,
      lastDay: 14,
    });
    expect(boardMonth("2026-02", "2026-12-14")).toMatchObject({ daysInMonth: 28, lastDay: null });
  });
});

describe("boardRows", () => {
  const month = boardMonth("2026-12", "2026-12-14");

  it("gives each elevator its state today, the month's days and billing counts", () => {
    const rows = boardRows(
      [el("1", "A", "x"), el("2", "A", "x"), el("3", "B", "y"), el("4", "B", "y")],
      [
        stop("1", "2026-12-13", null, "breakdown", true),
        stop("2", "2026-11-28", "2026-12-07", "power_outage", false),
        stop("2", "2026-12-10", null, "other", false, "reported"),
        stop("3", "2026-12-02", "2026-12-04", "awaiting_parts", true),
      ],
      month,
    );
    const [one, two, three, four] = rows;
    expect(one).toMatchObject({ state: "out_broken", stoppedDays: 2, excludedDays: 2 });
    expect(one!.periods).toMatchObject([
      { fromDay: 13, toDay: 14, kind: "broken", excluded: true },
    ]);
    expect(two).toMatchObject({
      state: "out_other",
      stoppedDays: 6 + 5,
      excludedDays: 0,
      unconfirmed: true,
    });
    expect(two!.periods[0]).toMatchObject({ fromDay: 1, toDay: 6, kind: "other", excluded: false });
    expect(three).toMatchObject({ state: "in_service", stoppedDays: 2, excludedDays: 2 });
    expect(four).toMatchObject({ state: "in_service", stoppedDays: 0, periods: [] });
  });

  it("takes the state from billing: excluded is Broken, billed is Out of Service (revise_2)", () => {
    const [billedBreakdown, excludedPowerCut] = boardRows(
      [el("1", "A", "x"), el("2", "A", "x")],
      [
        stop("1", "2026-12-13", null, "breakdown", false),
        stop("2", "2026-12-13", null, "power_outage", true),
      ],
      month,
    );
    expect(billedBreakdown).toMatchObject({ state: "out_other" });
    expect(billedBreakdown!.periods[0]).toMatchObject({ kind: "other", excluded: false });
    expect(excludedPowerCut).toMatchObject({ state: "out_broken" });
    expect(excludedPowerCut!.periods[0]).toMatchObject({ kind: "broken", excluded: true });
  });

  it("does not count a reported stop as excluded until it is confirmed", () => {
    const [row] = boardRows(
      [el("1", "A", "x")],
      [stop("1", "2026-12-14", null, "breakdown", true, "reported")],
      month,
    );
    expect(row).toMatchObject({ stoppedDays: 1, excludedDays: 0, unconfirmed: true });
    expect(row!.periods[0]).toMatchObject({ excluded: false });
  });

  it("reads a past month up to its last day", () => {
    const [row] = boardRows(
      [el("1", "A", "x")],
      [stop("1", "2026-11-20", null, "breakdown", true)],
      boardMonth("2026-11", "2026-12-14"),
    );
    expect(row).toMatchObject({ state: "out_broken", stoppedDays: 11 });
  });
});

describe("filterBoard and groupBoard", () => {
  const rows = boardRows(
    [
      el("1", "Beta", "str. Dacia 8"),
      el("2", "Alfa", "str. Ismail 3", "Bălți"),
      el("3", "Alfa", "bd. Moscova 1"),
    ],
    [stop("1", "2026-12-13", null, "breakdown", true)],
    boardMonth("2026-12", "2026-12-14"),
  );

  it("filters by state, search words and locality", () => {
    expect(filterBoard(rows, { state: "out_broken" }).map((r) => r.id)).toEqual(["1"]);
    expect(filterBoard(rows, { q: "ismail" }).map((r) => r.id)).toEqual(["2"]);
    expect(filterBoard(rows, { q: "L-3" }).map((r) => r.id)).toEqual(["3"]);
    expect(filterBoard(rows, { locality: "Bălți" }).map((r) => r.id)).toEqual(["2"]);
  });

  it("groups by client then address, alphabetically", () => {
    const groups = groupBoard(rows, "client");
    expect(groups.map((g) => g.title)).toEqual(["Alfa", "Beta"]);
    expect(groups[0]!.buildings.map((b) => b.address)).toEqual(["bd. Moscova 1", "str. Ismail 3"]);
  });

  it("groups by address alone, one group per building", () => {
    expect(groupBoard(rows, "address").map((g) => g.title)).toEqual([
      "bd. Moscova 1",
      "str. Dacia 8",
      "str. Ismail 3",
    ]);
  });
});
