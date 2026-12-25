/**
 * Improvement requests (ADR-100 part C): what any staff member may ask for,
 * and how the Global Admin moves a request towards an update. Pure: no I/O.
 */
export const SUGGESTION_KINDS = ["bug", "feature", "change"] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

/** The kind of a request that something in the CRM works wrongly. */
export const BUG_KIND = "bug" satisfies SuggestionKind;

/**
 * The three texts of a request mean other things for an error report: what
 * happened, what should have happened, and the steps that lead to it. Gives
 * the message keys (under `suggestions`) that name them for this kind.
 */
export function textKeys(kind: SuggestionKind): {
  current: string;
  proposal: string;
  benefit: string;
} {
  return kind === BUG_KIND
    ? { current: "bugCurrent", proposal: "bugProposal", benefit: "bugSteps" }
    : { current: "current", proposal: "proposal", benefit: "benefit" };
}

export const SUGGESTION_URGENCIES = ["low", "normal", "high"] as const;
export type SuggestionUrgency = (typeof SUGGESTION_URGENCIES)[number];

/** New → Under review → Planned → In progress → Done, or Declined, or Duplicate. */
export const SUGGESTION_STATUSES = [
  "new",
  "review",
  "planned",
  "in_progress",
  "done",
  "declined",
  "duplicate",
] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];

/** Still waiting for work: shown first, counted on the manager's window. */
export const OPEN_STATUSES: readonly SuggestionStatus[] = [
  "new",
  "review",
  "planned",
  "in_progress",
];

export const MAX_TITLE = 200;
export const MAX_TEXT = 4000;
export const MAX_BENEFIT = 2000;
export const MAX_COMMENT = 2000;
export const MAX_REASON = 500;
export const MAX_VERSION = 40;
export const MAX_PAGE = 300;
export const MAX_FILES = 10;

export interface StatusChange {
  status: SuggestionStatus;
  plannedVersion?: string | null;
  declineReason?: string | null;
  duplicateOf?: string | null;
}

/**
 * What a status change needs (null when fine): a reason to decline, the
 * other request for a duplicate (never itself), and a real change: the same
 * status is refused only when its fields (version, reason, other request)
 * stay the same too. Any status may follow any other: the Global Admin can
 * undo a step.
 */
export function statusProblem(
  current: StatusChange,
  self: string,
  change: StatusChange,
): "same_status" | "reason_required" | "duplicate_required" | "duplicate_self" | null {
  if (change.status === current.status) {
    const before = statusFields(current);
    const after = statusFields(change);
    if (
      before.plannedVersion === after.plannedVersion &&
      before.declineReason === after.declineReason &&
      before.duplicateOf === after.duplicateOf
    ) {
      return "same_status";
    }
  }
  if (change.status === "declined" && !change.declineReason?.trim()) return "reason_required";
  if (change.status === "duplicate") {
    if (!change.duplicateOf) return "duplicate_required";
    if (change.duplicateOf === self) return "duplicate_self";
  }
  return null;
}

/** The columns a status change writes: fields of other statuses are cleared. */
export function statusFields(change: StatusChange): {
  status: SuggestionStatus;
  plannedVersion: string | null;
  declineReason: string | null;
  duplicateOf: string | null;
} {
  const keepsPlan =
    change.status === "planned" || change.status === "in_progress" || change.status === "done";
  return {
    status: change.status,
    plannedVersion: keepsPlan ? change.plannedVersion?.trim() || null : null,
    declineReason: change.status === "declined" ? (change.declineReason?.trim() ?? null) : null,
    duplicateOf: change.status === "duplicate" ? (change.duplicateOf ?? null) : null,
  };
}

export interface TaskListItem {
  number: number;
  kind: SuggestionKind;
  title: string;
  page: string | null;
  current: string | null;
  proposal: string;
  benefit: string | null;
  urgency: SuggestionUrgency;
  author: string;
  votes: number;
  plannedVersion: string | null;
}

export interface TaskListLabels {
  heading: string;
  kind: Record<SuggestionKind, string>;
  urgency: Record<SuggestionUrgency, string>;
  window: string;
  now: string;
  wanted: string;
  benefit: string;
  /** The same three lines for an error report (textKeys). */
  bug: { now: string; wanted: string; steps: string };
  by: string;
  votes: string;
  version: string;
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * "Copy as task list": the planned requests as plain text to paste into a
 * Claude thread, most supported first, then by number.
 */
export function taskListText(items: readonly TaskListItem[], labels: TaskListLabels): string {
  const sorted = [...items].sort((a, b) => b.votes - a.votes || a.number - b.number);
  const blocks = sorted.map((r) => {
    const text =
      r.kind === BUG_KIND
        ? { now: labels.bug.now, wanted: labels.bug.wanted, benefit: labels.bug.steps }
        : labels;
    const lines = [
      `#${r.number} [${labels.kind[r.kind]}] ${oneLine(r.title)}`,
      r.page ? `   ${labels.window}: ${oneLine(r.page)}` : null,
      r.current ? `   ${text.now}: ${oneLine(r.current)}` : null,
      `   ${text.wanted}: ${oneLine(r.proposal)}`,
      r.benefit ? `   ${text.benefit}: ${oneLine(r.benefit)}` : null,
      `   ${labels.by}: ${r.author} · ${labels.urgency[r.urgency]} · ${labels.votes}: ${r.votes}` +
        (r.plannedVersion ? ` · ${labels.version}: ${r.plannedVersion}` : ""),
    ];
    return lines.filter((l): l is string => l !== null).join("\n");
  });
  return [labels.heading, "", ...blocks.flatMap((b, i) => (i ? ["", b] : [b]))].join("\n");
}
