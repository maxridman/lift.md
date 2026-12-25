import { describe, expect, it } from "vitest";

import {
  statusFields,
  statusProblem,
  type TaskListItem,
  taskListText,
  textKeys,
} from "./suggestions";

const SELF = "00000000-0000-7000-8000-000000000001";
const OTHER = "00000000-0000-7000-8000-000000000002";

describe("statusProblem", () => {
  it("accepts any move between statuses, so a step can be undone", () => {
    expect(statusProblem({ status: "done" }, SELF, { status: "review" })).toBeNull();
    expect(
      statusProblem({ status: "new" }, SELF, { status: "planned", plannedVersion: "2026.12.27" }),
    ).toBeNull();
  });

  it("refuses the same status, except re-planning for another version", () => {
    expect(statusProblem({ status: "review" }, SELF, { status: "review" })).toBe("same_status");
    expect(
      statusProblem({ status: "planned" }, SELF, { status: "planned", plannedVersion: "2027.01" }),
    ).toBeNull();
    // A new version on a request already in progress or done is a change too.
    expect(
      statusProblem({ status: "in_progress", plannedVersion: "2027.01" }, SELF, {
        status: "in_progress",
        plannedVersion: "2027.02",
      }),
    ).toBeNull();
    expect(
      statusProblem({ status: "done", plannedVersion: "2027.01" }, SELF, {
        status: "done",
        plannedVersion: " 2027.01 ",
      }),
    ).toBe("same_status");
    expect(
      statusProblem({ status: "declined", declineReason: "Old" }, SELF, {
        status: "declined",
        declineReason: "Clearer reason",
      }),
    ).toBeNull();
  });

  it("asks a reason to decline and the other request for a duplicate", () => {
    expect(
      statusProblem({ status: "new" }, SELF, { status: "declined", declineReason: "  " }),
    ).toBe("reason_required");
    expect(statusProblem({ status: "new" }, SELF, { status: "duplicate" })).toBe(
      "duplicate_required",
    );
    expect(statusProblem({ status: "new" }, SELF, { status: "duplicate", duplicateOf: SELF })).toBe(
      "duplicate_self",
    );
    expect(
      statusProblem({ status: "new" }, SELF, { status: "duplicate", duplicateOf: OTHER }),
    ).toBeNull();
  });
});

describe("statusFields", () => {
  it("keeps only the fields of the new status", () => {
    expect(
      statusFields({ status: "declined", declineReason: " too costly ", plannedVersion: "x" }),
    ).toEqual({
      status: "declined",
      plannedVersion: null,
      declineReason: "too costly",
      duplicateOf: null,
    });
    expect(
      statusFields({ status: "done", plannedVersion: "2026.12.27", duplicateOf: OTHER }),
    ).toEqual({
      status: "done",
      plannedVersion: "2026.12.27",
      declineReason: null,
      duplicateOf: null,
    });
  });
});

describe("taskListText", () => {
  const item = (n: number, votes: number, extra: Partial<TaskListItem> = {}): TaskListItem => ({
    number: n,
    kind: "change",
    title: `Request ${n}`,
    page: "Elevator Board",
    current: null,
    proposal: "Show the\nclient phone",
    benefit: null,
    urgency: "normal",
    author: "Ana",
    votes,
    plannedVersion: null,
    ...extra,
  });
  const labels = {
    heading: "Planned improvements",
    kind: { bug: "Error", feature: "New feature", change: "Change" },
    urgency: { low: "Low", normal: "Normal", high: "High" },
    window: "Window",
    now: "Now",
    wanted: "Wanted",
    benefit: "Why",
    bug: { now: "Happened", wanted: "Expected", steps: "Steps" },
    by: "By",
    votes: "Support",
    version: "Version",
  };

  it("lists the most supported first, one block per request, text on one line", () => {
    const text = taskListText(
      [item(1, 0), item(2, 3, { benefit: "Saves calls", plannedVersion: "next" })],
      labels,
    );
    expect(text).toBe(
      [
        "Planned improvements",
        "",
        "#2 [Change] Request 2",
        "   Window: Elevator Board",
        "   Wanted: Show the client phone",
        "   Why: Saves calls",
        "   By: Ana · Normal · Support: 3 · Version: next",
        "",
        "#1 [Change] Request 1",
        "   Window: Elevator Board",
        "   Wanted: Show the client phone",
        "   By: Ana · Normal · Support: 0",
      ].join("\n"),
    );
  });

  it("names an error report's texts as what happened, what was expected and the steps", () => {
    const text = taskListText(
      [item(5, 1, { kind: "bug", current: "Total is 0", benefit: "Open the\nboard" })],
      labels,
    );
    expect(text.split("\n").slice(2)).toEqual([
      "#5 [Error] Request 5",
      "   Window: Elevator Board",
      "   Happened: Total is 0",
      "   Expected: Show the client phone",
      "   Steps: Open the board",
      "   By: Ana · Normal · Support: 1",
    ]);
  });
});

describe("textKeys", () => {
  it("relabels the three texts only for an error report", () => {
    expect(textKeys("bug")).toEqual({
      current: "bugCurrent",
      proposal: "bugProposal",
      benefit: "bugSteps",
    });
    expect(textKeys("change")).toEqual({
      current: "current",
      proposal: "proposal",
      benefit: "benefit",
    });
  });
});
