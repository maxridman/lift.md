/**
 * Elevator IDs (Max, 2026-12-24, ADR-102): the equipment kind's letter and a
 * company-wide number from 10001, e.g. "L10001". Assigned once at creation and
 * never changed, so a later change of address or kind leaves the ID as it was
 * printed on the sticker. Replaces the "L10001" codes of ADR-094.
 */

export type EquipmentKind =
  | "passenger_elevator"
  | "freight_elevator"
  | "escalator"
  | "lifting_platform"
  | "other"
  | "travelator";

const KIND_LETTER: Record<EquipmentKind, string> = {
  passenger_elevator: "L",
  freight_elevator: "L",
  lifting_platform: "P",
  escalator: "E",
  travelator: "T",
  other: "X",
};

/** The kind's letter in the ID: L elevator (passenger or freight), P platform, E escalator, T travelator, X other. */
export function kindLetter(kind: EquipmentKind): string {
  return KIND_LETTER[kind];
}

export interface ElevatorCodeParts {
  kind: EquipmentKind;
  /** The next value of `register.elevator_no_seq` (from 10001). */
  no: number;
}

/** "L10001": the form stored, printed and shown. */
export function elevatorCode(parts: ElevatorCodeParts): string {
  return `${kindLetter(parts.kind)}${parts.no}`;
}

/** The order lists use (matches `elevator.code_sort`): the number, whatever the letter. */
export function codeSortKey(code: string): number {
  const match = /^[LEPTX](\d{5})$/.exec(code);
  return match ? Number(match[1]) : 0;
}

/** Cyrillic letters that look like the Latin ones in a code (typed "ВО 1234 Р 2"). */
const LOOKALIKE: Record<string, string> = {
  а: "A",
  в: "B",
  е: "E",
  к: "K",
  м: "M",
  н: "H",
  о: "O",
  р: "P",
  с: "C",
  т: "T",
  у: "Y",
  х: "X",
};
/** The Latin letter on the same key of a Russian keyboard ("ищ" typed for "bo"). */
const LAYOUT: Record<string, string> = {
  й: "Q",
  ц: "W",
  у: "E",
  к: "R",
  е: "T",
  н: "Y",
  г: "U",
  ш: "I",
  щ: "O",
  з: "P",
  ф: "A",
  ы: "S",
  в: "D",
  а: "F",
  п: "G",
  р: "H",
  о: "J",
  л: "K",
  д: "L",
  я: "Z",
  ч: "X",
  с: "C",
  м: "V",
  и: "B",
  т: "N",
  ь: "M",
};

// The letter, then at most one dash or space, then five digits. Not after another letter or
// digit, nor after a number and spaces ("2 x 16000" is a size, not X16000).
const CODE_SOURCE = `(?<![\\p{L}\\p{N}])(?<!\\p{N}\\s{1,3})([LEPTX])([ -]?)([1-9]\\d{4})(?![\\p{L}\\p{N}])`;
const CAPITALS = "LEPTX";

function fold(text: string, map: Record<string, string>): string {
  let out = "";
  for (const ch of text) {
    const upper = ch.toUpperCase();
    // One character out for one in ("ß" would become "SS"), so match spans fit the original.
    out += map[ch.toLowerCase()] ?? (upper.length === ch.length ? upper : ch);
  }
  return out;
}

/** The text in the forms a code may have been typed in: look-alike letters, then keyboard layout. */
function readings(text: string): string[] {
  return [fold(text, LOOKALIKE), fold(text, LAYOUT)];
}

interface Found {
  from: number;
  to: number;
  code: string;
}

/**
 * Every ID in the text, in order. A space between letter and digits counts only after a
 * typed Latin capital ("L 10001"): a lone small letter before a number is usually a word
 * ("e 12000" is Romanian "is 12000", "у 12000" Russian "at 12000").
 */
function found(text: string): Found[] {
  const byStart = new Map<number, Found>();
  for (const reading of readings(text)) {
    for (const m of reading.matchAll(new RegExp(CODE_SOURCE, "gu"))) {
      if (m[2] === " " && !CAPITALS.includes(text[m.index]!)) continue;
      if (!byStart.has(m.index)) {
        byStart.set(m.index, { from: m.index, to: m.index + m[0].length, code: `${m[1]}${m[3]}` });
      }
    }
  }
  return [...byStart.values()].sort((x, y) => x.from - y.from);
}

/** The first elevator ID in free text, in its stored form, or null. */
export function liftCodeIn(text: string): string | null {
  return found(text)[0]?.code ?? null;
}

/** Every distinct elevator ID in free text, in the order they appear. */
export function liftCodesIn(text: string): string[] {
  return [...new Set(found(text).map((f) => f.code))];
}

/** The text without the IDs in it (what a report says beyond naming its elevator). */
export function withoutLiftCodes(text: string): string {
  // Both foldings map one character to one, so a match's span is the same in the original.
  let out = text;
  for (const { from, to } of found(text).reverse()) {
    out = out.slice(0, from) + " ".repeat(to - from) + out.slice(to);
  }
  return out
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/^[\s,.;:!?]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A Telegram start parameter for one elevator: letters, digits and `_` only ("lift_L10001"). */
export function startParamOfCode(code: string): string {
  return `lift_${code.replace(/\s+/g, "")}`;
}
