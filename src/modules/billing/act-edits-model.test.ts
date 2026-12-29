import fc from "fast-check";

import type { ActEditInput } from "./act-edits";
import {
  deleteAct,
  distribute,
  type EditableAct,
  gridRow,
  parsePastedAmounts,
  parseStopDays,
  percentOf,
  removeUnit,
  setActTotal,
  setNumber,
  setPrice,
  setType,
  stopLabel,
  stoppedDays,
} from "./act-edits-model";

let next = 0;
const newId = () => `id-${++next}`;

const unit = (n: number, feeBani: string, buildingId = "b1") => ({
  contractUnitId: `u${n}`,
  elevatorId: `e${n}`,
  code: `L1000${n}`,
  buildingId,
  buildingType: "residential" as const,
  address: "str. Test 1",
  coverageFrom: "2026-01-01",
  coverageTo: null,
  feeBani,
  overrideBani: null as string | null,
  quarterBani: null as string | null,
});
const act = (over: Partial<EditableAct> = {}): EditableAct => ({
  number: "318",
  validUntil: null,
  quarterly: false,
  units: [unit(1, "100000"), unit(2, "50000", "b2")],
  stops: [{ id: "s1", elevatorId: "e2", from: "2026-12-02", until: "2026-12-04" }],
  netBani: "150000",
  ...over,
});
const lines = [
  { contractUnitId: "u1", netBani: "100000" },
  { contractUnitId: "u2", netBani: "50000" },
];

describe("deleting an act", () => {
  it("replaces every other edit and leaves no elevators", () => {
    const priced = setPrice(act(), [], "u1", "90000", newId);
    expect(gridRow(act(), priced).deletion).toBeUndefined();
    const edits = deleteAct("sent twice", newId);
    expect(edits).toEqual([{ id: expect.any(String), kind: "act_delete", reason: "sent twice" }]);
    expect(gridRow(act(), edits)).toMatchObject({
      deletion: { reason: "sent twice" },
      elevators: 0,
      elevatorsBefore: 2,
    });
  });
});

describe("typing into the grid", () => {
  it("shows and changes a quarter's amount, never the monthly price", () => {
    const quarter = act({
      quarterly: true,
      units: [{ ...unit(1, "100000"), quarterBani: "300000" }],
    });
    expect(gridRow(quarter, []).units[0]!.priceBani).toBe("300000");
    expect(setPrice(quarter, [], "u1", "300000", newId)).toEqual([]);
    expect(setPrice(quarter, [], "u1", "330000", newId)).toMatchObject([
      { scope: "month", amountBani: "330000" },
    ]);
  });

  it("keeps a hand-set amount to this act unless asked otherwise", () => {
    const byHand = act({ units: [{ ...unit(1, "100000"), overrideBani: "50000" }] });
    expect(setPrice(byHand, [], "u1", "52500", newId)).toMatchObject([{ scope: "month" }]);
    expect(setPrice(byHand, [], "u1", "52500", newId, "onward")).toMatchObject([
      { scope: "onward" },
    ]);
  });

  it("refuses a new sum when an elevator joins or leaves in the middle of the act", () => {
    const leaves = (lastDay: string): ActEditInput[] => [
      { id: "x", kind: "unit_remove", contractUnitId: "u2", lastDay },
    ];
    expect(setActTotal(act(), lines, leaves("2026-12-10"), "90000", newId, "2026-12")).toBeNull();
    expect(setActTotal(act(), lines, leaves("2026-11-30"), "90000", newId, "2026-12")).toHaveLength(
      2,
    );
  });

  it("makes an edit, keeps its id while typing on, and drops it when the old value is back", () => {
    const first = setPrice(act(), [], "u1", "80000", newId);
    expect(first).toMatchObject([{ kind: "fee", scope: "onward", amountBani: "80000" }]);
    const second = setPrice(act(), first, "u1", "90000", newId);
    expect(second[0]!.id).toBe(first[0]!.id);
    expect(setPrice(act(), second, "u1", "100000", newId)).toEqual([]);
    expect(setNumber(act(), [], " 318/1 ", newId)).toMatchObject([{ number: "318/1" }]);
    expect(setNumber(act(), [], "318", newId)).toEqual([]);
    expect(setNumber(act(), [], " ", newId)).toEqual([]);
  });

  it("keeps a quarter's price to its own act, and compares with an amount set by hand", () => {
    const quarterly = act({ quarterly: true });
    expect(setPrice(quarterly, [], "u1", "1", newId, "onward")).toMatchObject([{ scope: "month" }]);
    const byHand = act({ units: [{ ...unit(1, "100000"), overrideBani: "70000" }] });
    expect(setPrice(byHand, [], "u1", "70000", newId)).toEqual([]);
    expect(setPrice(byHand, [], "u1", "100000", newId)).toHaveLength(1);
  });

  it("changes the type of every building, or of one, where it differs", () => {
    expect(setType(act(), [], "commercial", newId)).toHaveLength(2);
    const one = setType(act(), [], "commercial", newId, "b1");
    expect(one).toMatchObject([{ buildingId: "b1" }]);
    expect(gridRow(act(), one)).toMatchObject({ type: null, typeEdited: true });
    expect(setType(act(), one, "residential", newId)).toEqual([]);
  });

  it("drops an elevator's other edits when it leaves the act", () => {
    let edits: ActEditInput[] = setPrice(act(), [], "u1", "80000", newId);
    edits = removeUnit(act(), edits, "u1", "2026-11-30", newId);
    expect(edits).toMatchObject([{ kind: "unit_remove", contractUnitId: "u1" }]);
    expect(setPrice(act(), edits, "u1", "1", newId)).toEqual(edits);
    expect(gridRow(act(), edits)).toMatchObject({ elevators: 1, elevatorsBefore: 2 });
  });

  it("shows the act with its edits on top", () => {
    const row = gridRow(act(), [
      { id: "a", kind: "number", number: "9" },
      { id: "b", kind: "stop_remove", idlePeriodId: "s1" },
      {
        id: "c",
        kind: "stop_add",
        elevatorId: "e1",
        from: "2026-12-12",
        lastDay: "2026-12-16",
        reason: "other",
      },
    ]);
    expect(row).toMatchObject({ number: "9", numberEdited: true, type: "residential" });
    expect(row.units[0]!.stopsAdded).toHaveLength(1);
    expect(row.units[1]).toMatchObject({ stops: [], stopsRemoved: [{ id: "s1" }] });
  });
});

describe("stopped days", () => {
  it.each([
    ["12-16", "2026-12", "2026-12-12", "2026-12-16"],
    ["12 – 16", "2026-12", "2026-12-12", "2026-12-16"],
    ["5", "2026-12", "2026-12-05", "2026-12-05"],
    ["28.11-3.12", "2026-12", "2026-11-28", "2026-12-03"],
    ["30.12-2", "2027-01", "2026-12-30", "2027-01-02"],
  ])("reads %s in %s", (text, month, from, lastDay) => {
    expect(parseStopDays(text, month)).toEqual({ from, lastDay });
  });

  it.each(["", "x", "16-12", "32", "1-2-3", "30.02", "5.13"])("refuses %s", (text) => {
    expect(parseStopDays(text, "2026-12")).toBeNull();
  });

  it("writes them short", () => {
    expect(stopLabel("2026-12-12", "2026-12-16", "2026-12")).toBe("12–16");
    expect(stopLabel("2026-12-12", "2026-12-12", "2026-12")).toBe("12");
    expect(stopLabel("2026-11-28", null, "2026-12")).toBe("28.11–…");
  });
});

describe("amounts", () => {
  it("reads a column copied from Excel", () => {
    expect(parsePastedAmounts("950,00\r\n1 020,50\tx\r\nabc\r\n-5\r\n")).toEqual([
      "95000",
      "102050",
      null,
      null,
    ]);
  });

  it("shares an amount out exactly", () => {
    const bani = fc.bigInt({ min: 0n, max: 10n ** 9n });
    fc.assert(
      fc.property(bani, fc.array(bani, { minLength: 1, maxLength: 30 }), (total, weights) => {
        const parts = distribute(total, weights);
        expect(parts).toHaveLength(weights.length);
        expect(parts.reduce((a, b) => a + b, 0n)).toBe(total);
        expect(parts.every((p) => p >= 0n)).toBe(true);
      }),
    );
    expect(distribute(100n, [])).toEqual([]);
    expect(distribute(10n, [0n, 0n, 0n])).toEqual([4n, 3n, 3n]);
  });

  it("turns a new sum of the act into prices from this month on", () => {
    expect(setActTotal(act(), lines, [], "300000", newId, "2026-12")).toMatchObject([
      { contractUnitId: "u1", scope: "onward", amountBani: "200000" },
      { contractUnitId: "u2", scope: "onward", amountBani: "100000" },
    ]);
    expect(setActTotal(act(), lines, [], "150000", newId, "2026-12")).toEqual([]);
  });

  it("keeps the sum to this act when days were stopped, and leaves parts alone", () => {
    const stopped = [lines[0]!, { contractUnitId: "u2", netBani: "40000" }];
    const edits = setActTotal(act({ netBani: "150000" }), stopped, [], "290000", newId, "2026-12")!;
    // 100 lei of parts stay; 2800 lei are shared 100 to 40.
    expect(edits).toMatchObject([
      { scope: "month", amountBani: "200000" },
      { scope: "month", amountBani: "80000" },
    ]);
    expect(
      setActTotal(act({ netBani: "150000" }), stopped, [], "9999", newId, "2026-12"),
    ).toBeNull();
  });

  it("changes a price by a percentage", () => {
    expect(percentOf("95000", "5")).toBe("99750");
    expect(percentOf("95000", "-2,5")).toBe("92625");
    expect(percentOf("333", "+10")).toBe("366");
    expect(percentOf("1", "-101")).toBeNull();
    expect(percentOf("1", "x")).toBeNull();
  });
});

describe("an act's stopped days", () => {
  const COUNTED = [{ contractUnitId: "u2", idleDays: 2 }];
  const stop = { id: "n", kind: "stop_add", elevatorId: "e1", reason: "breakdown" } as const;
  const days = (over: Partial<EditableAct>, edits: ActEditInput[]) =>
    stoppedDays(act(over), gridRow(act(over), edits), COUNTED, "2026-12");

  it("adds the days typed in, both ends included, and takes off the removed ones", () => {
    expect(days({}, [])).toBe(2);
    expect(days({}, [{ ...stop, from: "2026-12-12", lastDay: "2026-12-16" }])).toBe(7);
    expect(days({}, [{ id: "r", kind: "stop_remove", idlePeriodId: "s1" }])).toBe(0);
  });

  it("leaves out an elevator taken off the act", () => {
    const gone = { id: "g", kind: "unit_remove", contractUnitId: "u2", lastDay: "2026-11-30" };
    expect(days({}, [gone as ActEditInput])).toBe(0);
  });

  it("shows the year of a stop from another one", () => {
    expect(stopLabel("2025-12-12", "2026-12-16", "2026-12")).toBe("12.12.2025–16");
  });

  it("counts only the act's own month, or its quarter", () => {
    const edit = { ...stop, from: "2026-11-28", lastDay: "2026-12-03" };
    expect(days({}, [edit])).toBe(5);
    expect(days({ quarterly: true }, [edit])).toBe(8);
  });
});
