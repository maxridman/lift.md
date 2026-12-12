/**
 * Project stages and status (pure, ADR-058). A project moves one stage at a
 * time; leaving installation completes it. Stepping back reopens the previous
 * stage (or installation of a completed project). Every move names the stage
 * the person saw, so a double click or a stale page never skips a stage.
 */
export const STAGES = ["configuration", "ordering", "procurement", "installation"] as const;
export const PROJECT_STATUSES = ["active", "on_hold", "completed", "cancelled"] as const;

export type Stage = (typeof STAGES)[number];
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface StageState {
  stage: Stage;
  status: ProjectStatus;
}

export type StageMove =
  | {
      ok: true;
      state: StageState;
      /** The stage that is now complete. */
      completed: Stage | null;
      /** The stage that starts now. */
      started: Stage | null;
      /** The stage that is open again. */
      reopened: Stage | null;
    }
  | { ok: false; code: "stage_changed" | "project_not_active" | "no_previous_stage" };

const LAST = STAGES.length - 1;

export function advance(state: StageState, from: Stage): StageMove {
  if (state.stage !== from) return { ok: false, code: "stage_changed" };
  if (state.status !== "active") return { ok: false, code: "project_not_active" };
  const i = STAGES.indexOf(state.stage);
  if (i === LAST) {
    return {
      ok: true,
      state: { stage: state.stage, status: "completed" },
      completed: state.stage,
      started: null,
      reopened: null,
    };
  }
  const next = STAGES[i + 1]!;
  return {
    ok: true,
    state: { stage: next, status: "active" },
    completed: state.stage,
    started: next,
    reopened: null,
  };
}

export function stepBack(state: StageState, from: Stage): StageMove {
  if (state.stage !== from) return { ok: false, code: "stage_changed" };
  if (state.status === "completed") {
    return {
      ok: true,
      state: { stage: state.stage, status: "active" },
      completed: null,
      started: null,
      reopened: state.stage,
    };
  }
  if (state.status !== "active") return { ok: false, code: "project_not_active" };
  const i = STAGES.indexOf(state.stage);
  if (i === 0) return { ok: false, code: "no_previous_stage" };
  const previous = STAGES[i - 1]!;
  return {
    ok: true,
    state: { stage: previous, status: "active" },
    completed: null,
    started: null,
    reopened: previous,
  };
}

const STATUS_MOVES: Record<ProjectStatus, readonly ProjectStatus[]> = {
  active: ["on_hold", "cancelled"],
  on_hold: ["active", "cancelled"],
  completed: [],
  cancelled: [],
};

/** A change of status by hand (completion happens only by advancing past installation). */
export function changeStatus(
  from: ProjectStatus,
  to: ProjectStatus,
): { ok: true } | { ok: false; code: "status_unchanged" | "status_not_allowed" } {
  if (from === to) return { ok: false, code: "status_unchanged" };
  return STATUS_MOVES[from].includes(to) ? { ok: true } : { ok: false, code: "status_not_allowed" };
}
