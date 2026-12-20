import { VISIT_STATUS_LOG_KIND, visitStatusOf } from "./visit-status";
import type { Proposal, SuggestionKind, TargetKind } from "./structure";

/**
 * Pure rules of the quick action buttons (M5 phase 7, ADR-063, F6). The
 * buttons sit under the bot's "Saved for …" confirmation; a press becomes a
 * suggestion (origin "button") for office review, like the structurer's.
 */
export type QuickAction =
  | "visit"
  | "stopped"
  | "halted"
  | "back"
  | "part"
  | "progress"
  | "problem"
  | "materials"
  | "breakdown"
  | "planned"
  | "false_call"
  | "other_problem"
  | "working"
  | "rescue";

/**
 * The buttons a lift report shows (CRM revision 2 T1, Max 2026-12-15): Breakdown,
 * Planned Maintenance, False Call, Other Problem, and Back in service.
 */
const ACTIONS_FOR: Record<TargetKind, readonly QuickAction[]> = {
  elevator: ["breakdown", "planned", "false_call", "other_problem", "back"],
  // The installation group's three buttons (bot v2, ADR-092): progress, a problem, materials.
  project: ["progress", "problem", "materials"],
  none: [],
};

/**
 * Every press a lift report takes: the buttons above, Breakdown's follow-up ones
 * (Max 2026-12-14: Out of Service is either broken (stopped) or no power / other
 * (halted); still working; part needed), and the earlier cards' Visit done.
 * Rescue is never a button: the bot reads it from the words.
 */
const ACCEPTED_FOR: Record<TargetKind, readonly QuickAction[]> = {
  elevator: [...ACTIONS_FOR.elevator, "stopped", "halted", "working", "part", "visit"],
  project: ACTIONS_FOR.project,
  none: [],
};

/** Breakdown's follow-up buttons: is the lift stopped (and why), still working, or is a part needed. */
export const BREAKDOWN_ACTIONS: readonly QuickAction[] = ["stopped", "halted", "working", "part"];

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
  halted: "h",
  back: "b",
  part: "p",
  progress: "g",
  problem: "x",
  materials: "m",
  breakdown: "k",
  planned: "n",
  false_call: "f",
  other_problem: "o",
  working: "w",
  rescue: "r",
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
    action === "stopped" ||
    action === "halted" ||
    action === "part" ||
    action === "progress" ||
    action === "problem" ||
    action === "materials" ||
    action === "other_problem" ||
    action === "working"
  );
}

/** Whether an action fits a report's target (the target may have moved since the button was sent). */
export function fitsTarget(action: QuickAction, targetKind: TargetKind): boolean {
  return ACCEPTED_FOR[targetKind].includes(action);
}

const KIND: Record<QuickAction, SuggestionKind> = {
  visit: "visit",
  stopped: "idle_start",
  halted: "idle_start",
  back: "idle_end",
  part: "part",
  progress: "progress",
  problem: "other",
  materials: "part",
  // Breakdown only opens its follow-up buttons; its kind is never stored.
  breakdown: "other",
  planned: "visit",
  false_call: "visit",
  rescue: "visit",
  other_problem: "other",
  working: "other",
};

/** Presses recorded in the lift's service log at once, with no office step (CRM revision 2 T1). */
export const LOGGED_NOW = {
  planned: "maintenance_visit",
  false_call: "false_call",
  rescue: "rescue",
} as const satisfies Partial<Record<QuickAction, string>>;

export function isLoggedNow(action: QuickAction): action is keyof typeof LOGGED_NOW {
  return action in LOGGED_NOW;
}

/** The service log kind a visit suggestion becomes: its extra status's, its button's, else a maintenance visit. */
export function visitLogKind(
  proposal: unknown,
): "maintenance_visit" | "false_call" | "rescue" | "repair" | "note" {
  // A closed visit's extra status (bot v2) keeps its own kind.
  const status = visitStatusOf(proposal);
  if (status) return VISIT_STATUS_LOG_KIND[status];
  const button = (proposal as { button?: unknown } | null)?.button;
  return typeof button === "string" && button in LOGGED_NOW
    ? LOGGED_NOW[button as keyof typeof LOGGED_NOW]
    : "maintenance_visit";
}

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
    case "breakdown":
      return { kind: KIND[action], proposal: { ...base, summary: null } };
    case "planned":
    case "false_call":
    case "rescue":
    case "other_problem":
    case "working":
      return { kind: KIND[action], proposal: { ...base, summary: detail } };
    case "stopped":
    case "halted":
      return {
        kind: KIND[action],
        proposal: {
          ...base,
          summary: detail,
          reason: detail,
          stop_reason:
            action === "stopped"
              ? "breakdown"
              : saysNoPower(detail ?? "")
                ? "power_outage"
                : "other",
        },
      };
    case "progress":
    case "problem":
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

/** Servicing's stop reasons the bot records (`@/modules/servicing` IDLE_REASONS). */
export type StopReason = "breakdown" | "power_outage" | "other";
const STOP_REASONS = new Set<string>(["breakdown", "power_outage", "other"]);

/**
 * Phrases for a power cut (RO, RU, EN), diacritics folded. Only explicit ones:
 * "curentă", "motor electric" or "lumina din cabină" are no power cut, and a
 * misread would keep a broken lift's days billed.
 */
const NO_POWER = new RegExp(
  [
    "fara (curent|lumina|energie)",
    "nu (este|e|avem|are|exista) (curent|lumina|energie)",
    "lipsa (de )?(curent|energie)",
    "lipseste curentul",
    "curentul (a fost |e |este )?(oprit|deconectat|lipseste|intrerupt)",
    "(pana|cadere) de curent",
    "deconectat de la (curent|retea)",
    "нет (света|электричеств|напряжени|питани)",
    "отключ\\p{L}* (свет|электр)",
    "обесточ",
    "no (power|electricity)",
    "power (outage|cut)",
  ]
    .map((phrase) => `(^|[^\\p{L}])${phrase}`)
    .join("|"),
  "u",
);

export function saysNoPower(text: string): boolean {
  return NO_POWER.test(fold(text));
}

/**
 * The servicing reason a stop suggestion records: the button the technician
 * pressed (🔴 broken, 🟠 no power / other), else for the model's stop "no
 * power" when its words say so, else a breakdown.
 */
export function stopReasonOf(proposal: unknown): StopReason {
  const p = (proposal ?? {}) as Record<string, unknown>;
  if (typeof p.stop_reason === "string" && STOP_REASONS.has(p.stop_reason)) {
    return p.stop_reason as StopReason;
  }
  // 🔴 pressed before stop reasons were kept: a breakdown, whatever the words say.
  if (p.button === "stopped") return "breakdown";
  const words = [p.reason, p.summary].filter((v): v is string => typeof v === "string").join(" ");
  return saysNoPower(words) ? "power_outage" : "breakdown";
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

/**
 * Words that say the technician came to free people stuck in the lift (a
 * rescue or evacuation call; RO, RU, Russian in Latin letters), diacritics
 * folded. Only explicit phrases that name the people: "blocat" alone is a
 * stuck door, "evacuat apa" is water pumped out of the pit, and a negated
 * phrase ("nu sunt oameni blocati", "нет застрявших людей") is no rescue.
 */
const PEOPLE_RO = "(oameni|persoane|persoana|pasageri|pasager|copii|copil)";
const PEOPLE_RU = "(люд|человек|пассажир|ребен|дет)";
const RESCUE = new RegExp(
  [
    `evacuare (de |a )?${PEOPLE_RO}`,
    `evacuat\\p{L}* ${PEOPLE_RO}`,
    `deblocare (de |a )?${PEOPLE_RO}`,
    `${PEOPLE_RO} (blocat|ramas|inchis)`,
    `am (scos|eliberat|evacuat) ${PEOPLE_RO}`,
    `salvare (de |a )?${PEOPLE_RO}`,
    `эвакуаци\\p{L}* ${PEOPLE_RU}`,
    `эвакуировал\\p{L}* ${PEOPLE_RU}`,
    `застрял\\p{L}* ${PEOPLE_RU}`,
    `${PEOPLE_RU}\\p{L}* застрял`,
    `(освободил|вытащил|выпустил)\\p{L}* ${PEOPLE_RU}`,
    "zastrial\\p{L}* (lud|chelovek|passazhir)",
    "(lud|chelovek|passazhir)\\p{L}* zastrial",
  ]
    .map((phrase) => `(^|[^\\p{L}])${phrase}`)
    .join("|"),
  "u",
);
/** A negation one or two words before the phrase ("nu sunt oameni blocati", "нет застрявших"). */
const NEGATED = /(^|[^\p{L}])(nu|fara|nici|не|нет|без|ne|net|bez)(\s+\p{L}+){0,2}\s*$/u;

export function saysRescue(text: string): boolean {
  const folded = fold(text);
  const match = RESCUE.exec(folded);
  if (!match) return false;
  // Only the words of the same clause count for a negation.
  const lead = /^[^\p{L}]?/u.exec(match[0])![0].length;
  const before = folded
    .slice(0, match.index + lead)
    .split(/[.,;!?\n]/u)
    .at(-1)!;
  return !NEGATED.test(before);
}

/** A short answer, not a report: longer words are searched or kept as they are. */
const MAX_NO_LIFT_ANSWER = 60;
/**
 * Whole answers that say "none, it isn't about a lift" to "which lift?"
 * (RO, RU, EN), diacritics folded, a filler word ("просто", "doar", "just")
 * allowed first: a spare part for the office or the stock (Max 2026-12-20:
 * "Просто запчасть" got "elevator not found"). The whole answer must be
 * the phrase, so "Ismail 15 нужна запчасть" or "только запчасть на Ismail"
 * still name a lift.
 */
const NO_LIFT = new RegExp(
  `^((просто|только|это|чисто|just|only|doar|numai|e|este) )?(${[
    "не лифт",
    "не для лифта",
    "(нет|без) лифта",
    "(запчаст|детал)\\p{L}*( (для|на) склад\\p{L}*)?",
    "(на|для) склад\\p{L}*",
    "(nu|nu e|nu este|nu-i) (un |o )?(lift|ascensor)",
    "fara (lift|ascensor)",
    "(o )?(piesa|piese)( de schimb)?( (pentru|pe|in) (stoc|depozit))?",
    "(pentru|pe|in) (stoc|depozit)",
    "not (a |an )?(lift|elevator)",
    "no (lift|elevator)",
    "(a )?(spare )?parts?( for (the )?stock)?",
  ].join("|")})$`,
  "u",
);

/** True when a short answer says the report is about no lift (a spare part, the stock). */
export function saysNoLift(text: string): boolean {
  const words = text.trim();
  if (!words || words.length > MAX_NO_LIFT_ANSWER) return false;
  const folded = fold(words)
    .replace(/[^\p{L}\p{N}-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return NO_LIFT.test(folded);
}
