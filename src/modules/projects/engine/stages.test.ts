import { describe, expect, it } from "vitest";

import { advance, changeStatus, STAGES, type StageState, stepBack } from "./stages";

const at = (stage: StageState["stage"]): StageState => ({ stage, status: "active" });

describe("advance", () => {
  it("moves one stage forward and completes the one it leaves", () => {
    expect(advance(at("configuration"), "configuration")).toEqual({
      ok: true,
      state: { stage: "ordering", status: "active" },
      completed: "configuration",
      started: "ordering",
      reopened: null,
    });
  });

  it("completes the project from installation", () => {
    expect(advance(at("installation"), "installation")).toMatchObject({
      ok: true,
      state: { stage: "installation", status: "completed" },
      completed: "installation",
      started: null,
    });
  });

  it("refuses a stale view (two clicks never skip a stage) and a project that is not active", () => {
    expect(advance(at("ordering"), "configuration")).toEqual({ ok: false, code: "stage_changed" });
    expect(advance({ stage: "ordering", status: "on_hold" }, "ordering")).toEqual({
      ok: false,
      code: "project_not_active",
    });
    expect(advance({ stage: "installation", status: "completed" }, "installation")).toEqual({
      ok: false,
      code: "project_not_active",
    });
  });

  it("walks the four stages in order", () => {
    let state: StageState = at("configuration");
    const seen = [state.stage];
    for (;;) {
      const r = advance(state, state.stage);
      if (!r.ok) throw new Error(r.code);
      state = r.state;
      if (state.status === "completed") break;
      seen.push(state.stage);
    }
    expect(seen).toEqual([...STAGES]);
  });
});

describe("stepBack", () => {
  it("reopens the previous stage", () => {
    expect(stepBack(at("procurement"), "procurement")).toEqual({
      ok: true,
      state: { stage: "ordering", status: "active" },
      completed: null,
      started: null,
      reopened: "ordering",
    });
  });

  it("reopens installation of a completed project", () => {
    expect(stepBack({ stage: "installation", status: "completed" }, "installation")).toMatchObject({
      ok: true,
      state: { stage: "installation", status: "active" },
      reopened: "installation",
    });
  });

  it("refuses the first stage, a stale view and a held or cancelled project", () => {
    expect(stepBack(at("configuration"), "configuration")).toEqual({
      ok: false,
      code: "no_previous_stage",
    });
    expect(stepBack(at("ordering"), "procurement")).toEqual({ ok: false, code: "stage_changed" });
    expect(stepBack({ stage: "ordering", status: "cancelled" }, "ordering")).toEqual({
      ok: false,
      code: "project_not_active",
    });
  });
});

describe("changeStatus", () => {
  it("holds, resumes and cancels", () => {
    expect(changeStatus("active", "on_hold")).toEqual({ ok: true });
    expect(changeStatus("on_hold", "active")).toEqual({ ok: true });
    expect(changeStatus("on_hold", "cancelled")).toEqual({ ok: true });
    expect(changeStatus("active", "cancelled")).toEqual({ ok: true });
  });

  it("never leaves cancelled or completed by hand, and refuses no change", () => {
    expect(changeStatus("cancelled", "active")).toEqual({ ok: false, code: "status_not_allowed" });
    expect(changeStatus("completed", "on_hold")).toEqual({ ok: false, code: "status_not_allowed" });
    expect(changeStatus("active", "completed")).toEqual({ ok: false, code: "status_not_allowed" });
    expect(changeStatus("active", "active")).toEqual({ ok: false, code: "status_unchanged" });
  });
});
