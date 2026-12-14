import type { Proposal, SuggestionKind, TargetKind } from "./structure";

/**
 * Pure rules of the quick action buttons (M5 phase 7, ADR-063, F6). The
 * buttons sit under the bot's "Saved for …" confirmation; a press becomes a
 * suggestion (origin "button") for office review, like the structurer's.
 */
export type QuickAction = "visit" | "stopped" | "back" | "part" | "progress" | "materials";

const ACTIONS_FOR: Record<TargetKind, readonly QuickAction[]> = {
  elevator: ["visit", "stopped", "back", "part"],
  project: ["progress", "materials"],
  none: [],
};

/** The permission a press needs, by target: writing the service log or working project tasks. */
export const ACTION_PERMISSION = {
  elevator: "servicing.log.write",
  project: "projects.task.work",
} as const;

export function actionsFor(targetKind: TargetKind): readonly QuickAction[] {
  return ACTIONS_FOR[targetKind];
}

const CODE: Record<QuickAction, string> = {
  visit: "v",
  stopped: "s",
  back: "b",
  part: "p",
  progress: "g",
  materials: "m",
};
const BY_CODE = new Map(
  Object.entries(CODE).map(([action, code]) => [code, action as QuickAction]),
);

/** Button data: `q:<action>:<message id>` (40 bytes, within Telegram's 64). */
export function encodeAction(action: QuickAction, messageId: string): string {
  return `q:${CODE[action]}:${messageId}`;
}

export function decodeAction(
  data: string | undefined,
): { action: QuickAction; messageId: string } | null {
  const match = /^q:([a-z]):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/.exec(
    data ?? "",
  );
  const action = match ? BY_CODE.get(match[1]!) : undefined;
  return action ? { action, messageId: match![2]! } : null;
}

export function isActionData(data: string | undefined): boolean {
  return (data ?? "").startsWith("q:");
}

/** Actions that ask one more message (the reason, the part, what was done). */
export function needsDetail(action: QuickAction): boolean {
  return (
    action === "stopped" || action === "part" || action === "progress" || action === "materials"
  );
}

/** Whether an action fits a report's target (the target may have moved since the button was sent). */
export function fitsTarget(action: QuickAction, targetKind: TargetKind): boolean {
  return ACTIONS_FOR[targetKind].includes(action);
}

const KIND: Record<QuickAction, SuggestionKind> = {
  visit: "visit",
  stopped: "idle_start",
  back: "idle_end",
  part: "part",
  progress: "progress",
  materials: "part",
};

/** Longest detail kept from the follow-up message. */
export const MAX_DETAIL = 500;
/** Button suggestions ever made on one report (the position column allows 0 to 9). */
export const MAX_BUTTON_SUGGESTIONS = 10;

export interface PartRequest {
  part_name: string;
  quantity: number | null;
  unit: string | null;
}

const UNITS = "buc|bucăți|bucati|pcs|pc|шт|штук|m|м|kg|кг|l|л|set|seturi|компл";

/** "door contact 2 pcs", "contact usa x2", "кнопка 3 шт" → name, quantity, unit. */
export function parsePart(text: string): PartRequest {
  const clean = text.trim().replace(/\s+/g, " ");
  const match = new RegExp(
    `^(.*?)[\\s,;:]+(?:x\\s*)?(\\d{1,4}(?:[.,]\\d{1,2})?)\\s*(${UNITS})?\\.?$`,
    "iu",
  ).exec(clean);
  if (!match || !match[1]!.trim()) return { part_name: clean, quantity: null, unit: null };
  const quantity = Number(match[2]!.replace(",", "."));
  return {
    part_name: match[1]!.trim(),
    quantity: quantity > 0 ? quantity : null,
    unit: match[3] ? match[3].toLowerCase() : null,
  };
}

/** The suggestion a press (and its detail, if asked) makes; `at` is the press time. */
export function proposalFor(
  action: QuickAction,
  input: { detail: string | null; at: Date },
): Proposal {
  const detail = input.detail?.trim().slice(0, MAX_DETAIL) || null;
  const at = input.at.toISOString();
  const base = { button: action, at };
  switch (action) {
    case "visit":
    case "back":
      return { kind: KIND[action], proposal: { ...base, summary: null } };
    case "stopped":
      return { kind: KIND[action], proposal: { ...base, summary: detail, reason: detail } };
    case "progress":
      return { kind: KIND[action], proposal: { ...base, summary: detail } };
    case "part":
    case "materials":
      return {
        kind: KIND[action],
        proposal: { ...base, summary: detail, ...(detail ? parsePart(detail) : {}) },
      };
  }
}

/**
 * Words that say a lift is stopped, as technicians write them (RO, RU and
 * Russian typed in Latin letters; Max's group screenshots, 2026-12-14). When
 * a report already says this, "Lift stopped" takes the report's words as
 * the reason instead of asking again.
 */
const STOPPED_CUES = [
  "stationeaza",
  "nu functioneaza",
  "nu lucreaza",
  "nu merge",
  "oprit",
  "oprita",
  "blocat",
  "blocata",
  "avarie",
  "avariat",
  "sta",
  "не работает",
  "не работают",
  "стоит",
  "остановлен",
  "остановился",
  "сломался",
  "сломан",
  "авария",
  "ne rabotaet",
  "stoit",
];

/** Cues that only mean "stopped" when the lift is the subject ("стоит заказать" is not). */
const SUBJECT_CUES = new Set(["sta", "стоит", "stoit"]);
const LIFT_WORDS = ["lift", "liftul", "ascensorul", "лифт", "лифты"];

function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** True when the words say the lift is stopped or broken (diacritics folded). */
export function saysStopped(text: string): boolean {
  const folded = ` ${fold(text).replace(/[^\p{L}\p{N}]+/gu, " ")} `;
  // Whole words only: "opritor" (a stop buffer) or "defectul remediat" are no stop.
  return STOPPED_CUES.some((cue) => {
    const word = ` ${fold(cue)} `;
    if (!SUBJECT_CUES.has(cue)) return folded.includes(word);
    return LIFT_WORDS.some((lift) => folded.includes(` ${lift}${word}`));
  });
}
