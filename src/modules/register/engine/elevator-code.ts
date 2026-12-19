/**
 * Elevator codes (Max, 2026-12-19): code area, the building's company-wide
 * number, the equipment kind and the elevator's number in its building, e.g.
 * "BO 1234 P 2". Assigned once at creation and never changed, so a later move
 * of area, address or kind leaves the code as it was printed on the sticker.
 */

export type EquipmentKind =
  | "passenger_elevator"
  | "freight_elevator"
  | "escalator"
  | "lifting_platform"
  | "other"
  | "travelator";

const KIND_LETTER: Record<EquipmentKind, string> = {
  passenger_elevator: "P",
  freight_elevator: "C",
  lifting_platform: "F",
  escalator: "E",
  travelator: "T",
  other: "X",
};

/** The kind's letter in the code: P passenger, C cargo, F platform, E, T, X other. */
export function kindLetter(kind: EquipmentKind): string {
  return KIND_LETTER[kind];
}

export interface ElevatorCodeParts {
  area: string;
  buildingNo: number;
  kind: EquipmentKind;
  n: number;
}

/** "BO 1234 P 2": the form stored, printed and shown. */
export function elevatorCode(parts: ElevatorCodeParts): string {
  return `${parts.area} ${parts.buildingNo} ${kindLetter(parts.kind)} ${parts.n}`;
}

/** The order lists use (matches `elevator.code_sort`): building number, then number in it. */
export function codeSortKey(code: string): number {
  const [, buildingNo, , n] = code.split(" ");
  return Number(buildingNo ?? 0) * 1000 + Number(n ?? 0) || 0;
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

const SEP = "[\\s.\\-/]*";
const CODE_SOURCE = `(?<![\\p{L}\\p{N}])([A-Z]{2})${SEP}(\\d{4,6})${SEP}([PCFETX])${SEP}(\\d{1,3})(?![\\p{L}\\p{N}])`;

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

/** The first elevator code in free text, in its stored form, or null. */
export function liftCodeIn(text: string): string | null {
  for (const reading of readings(text)) {
    const match = new RegExp(CODE_SOURCE, "u").exec(reading);
    if (match) return `${match[1]} ${Number(match[2])} ${match[3]} ${Number(match[4])}`;
  }
  return null;
}

/** The text without the codes in it (what a report says beyond naming its elevator). */
export function withoutLiftCodes(text: string): string {
  // Both foldings map one character to one, so a match's span is the same in the original.
  let out = text;
  for (const reading of readings(text)) {
    const spans = [...reading.matchAll(new RegExp(CODE_SOURCE, "gu"))].map(
      (m) => [m.index, m.index + m[0].length] as const,
    );
    for (const [from, to] of spans.reverse()) {
      out = out.slice(0, from) + " ".repeat(to - from) + out.slice(to);
    }
  }
  return out
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/^[\s,.;:!?]+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** A Telegram start parameter for one elevator: letters, digits and `_` only ("lift_BO1234P2"). */
export function startParamOfCode(code: string): string {
  return `lift_${code.replace(/\s+/g, "")}`;
}
