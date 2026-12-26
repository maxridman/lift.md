/**
 * Safety parts of a lift (ADR-106 step 1b): the components that Government
 * Decision 8/2016 (Directive 2014/33/EU, annex III) lets on the market only
 * with a declaration of conformity. Item names are free text, so a person
 * says what an item is; the name only decides whether they must be asked.
 */
export const SAFETY_KINDS = [
  "none",
  "door_lock",
  "safety_gear",
  "overspeed_governor",
  "buffer",
  "rupture_valve",
  "safety_circuit",
  "uncontrolled_movement",
] as const;
export type SafetyKind = (typeof SAFETY_KINDS)[number];

/**
 * Tried in order, on the lower-case name without diacritics (й reads as и, ё
 * as е). Rather too wide than too narrow: a wrong guess costs one question, a
 * missed name lets a safety part through unasked.
 */
const HINTS: readonly (readonly [Exclude<SafetyKind, "none">, RegExp])[] = [
  [
    "rupture_valve",
    /(rupture|burst)[\s-]*valve|supap\S*\s+(de\s+)?(rupere|paracad)|клапан\S*\s+разрыв|разрывн\S*\s+клапан/,
  ],
  [
    "door_lock",
    /door[\s-]*(inter)?lock|landing[\s-]*lock|\binterlock|\block\b.*\bdoor|\bzavor|incuietoa?r\S*\s+(de\s+|a\s+|la\s+)?us|замо?к.*(двер|кабин|шахт|этаж)|(двер|кабин|шахт|этаж)\S*\s+замо?к|замо?к\S*\s+д[шк]([^а-я]|$)/,
  ],
  ["safety_gear", /safety[\s-]*gear|\bparacaz|\bparacad|\bparasut|ловител/],
  ["overspeed_governor", /\bgovernor|limitator\S*\s+(de\s+)?vitez|ограничител\S*\s+скорост/],
  [
    "uncontrolled_movement",
    /\bucmp?\b|rope[\s-]*(gripper|brake)|unintended|uncontrolled|miscar\S*\s+necontrolat|непреднамеренн|неконтролируем|канатн\S*\s+тормоз|\ba3\s+(device|valve|module)/,
  ],
  [
    "safety_circuit",
    /safety[\s-]*(circuit|relay|board|chain|module|controller)|(circuit|releu|plac|modul|lant|bloc|controler)\S*\s+(de\s+)?siguranta|(цеп|реле|плат|модул|блок|контроллер)\S*\s+безопасност/,
  ],
  ["buffer", /\bbuffers?\b|\btampo(n|ane)|буфер/],
];

export function suggestSafetyKind(name: string): Exclude<SafetyKind, "none"> | null {
  const text = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  return HINTS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

export type SafetyGap = "kind" | "certificate";

/** What still has to be done before an item may be ordered; null when nothing. */
export function safetyGap(line: {
  name: string;
  safetyKind: string | null;
  certificates: number;
}): SafetyGap | null {
  if (line.safetyKind === null) return suggestSafetyKind(line.name) ? "kind" : null;
  return line.safetyKind !== "none" && line.certificates === 0 ? "certificate" : null;
}

/** Shorter codes ("A1") name too many different parts to compare prices by. */
const MIN_CODE_LENGTH = 4;

/** What may stand inside a part number without meaning anything: spaces (also from web pages) and dashes. */
export const CODE_SEPARATORS = "[ \t\r\n\u00a0\u2007\u2009\u200b\u202f\ufeff\u2010\u2011\u2012–—-]";
const SEPARATORS = new RegExp(CODE_SEPARATORS, "g");

/**
 * A part number for comparing: without spaces and dashes, in capitals. Null
 * when too short. `selectPreviousPurchases` does the same in SQL.
 */
export function normalizeCode(code: string | null): string | null {
  const plain = (code ?? "").replace(SEPARATORS, "").toUpperCase();
  return plain.length >= MIN_CODE_LENGTH ? plain : null;
}
