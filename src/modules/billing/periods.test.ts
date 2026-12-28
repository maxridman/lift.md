import { describe, expect, it } from "vitest";

import { closesQuarter, periodLabel, quarterMonths } from "./periods";

describe("calendar quarters", () => {
  it("bills a quarter with its last month", () => {
    const months = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, "0")}`);
    expect(months.filter(closesQuarter)).toEqual(["2027-03", "2027-06", "2027-09", "2027-12"]);
    expect(quarterMonths("2027-01")).toEqual(["2027-01", "2027-02", "2027-03"]);
    expect(quarterMonths("2027-06")).toEqual(["2027-04", "2027-05", "2027-06"]);
    expect(quarterMonths("2027-11")).toEqual(["2027-10", "2027-11", "2027-12"]);
  });

  it("names a month or a quarter in each language", () => {
    expect(periodLabel("2027-03", false, "ro")).toBe("Martie 2027");
    expect(periodLabel("2027-03", true, "ro")).toBe("Ianuarie – martie 2027");
    expect(periodLabel("2027-06", true, "ru")).toBe("Апрель – июнь 2027");
    expect(periodLabel("2027-12", true, "en")).toBe("October – December 2027");
  });
});
