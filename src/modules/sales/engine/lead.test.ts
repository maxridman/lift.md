import { describe, expect, it } from "vitest";

import { BUILDING_STAGES, CLIENT_PROJECT_STAGES, leadTitle, TITLE_MAX } from "./lead";

describe("lead details (CRM revision 2)", () => {
  it("fills an empty title from the name and the place", () => {
    expect(leadTitle("Ion Popescu", "str. Ismail 12")).toBe("Ion Popescu, str. Ismail 12");
    expect(leadTitle(" Ion Popescu ", null)).toBe("Ion Popescu");
    expect(leadTitle("Ion", "  ")).toBe("Ion");
  });

  it("keeps a long title within the column's limit", () => {
    const title = leadTitle("A".repeat(150), "B".repeat(150));
    expect(title).toHaveLength(TITLE_MAX);
    expect(title.endsWith("…")).toBe(true);
  });

  it("offers the project and building stages in the PM's order", () => {
    expect(CLIENT_PROJECT_STAGES).toEqual([
      "idea",
      "design_in_progress",
      "design_approved",
      "permit_issued",
      "no_design_needed",
    ]);
    expect(BUILDING_STAGES).toEqual([
      "planned",
      "under_construction",
      "shaft_built",
      "finished",
      "existing",
    ]);
  });
});
