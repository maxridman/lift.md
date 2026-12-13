/**
 * The words of a free-text lift description worth matching (M5 picker):
 * letters or digits, at least 3 letters or 2 digits, without the common
 * words of a field report in Romanian, Russian or English. At most 8.
 */
const STOP = new Set([
  // ro
  "str",
  "strada",
  "bd",
  "bul",
  "bulevardul",
  "lift",
  "liftul",
  "lifturi",
  "bloc",
  "blocul",
  "scara",
  "nu",
  "se",
  "cu",
  "din",
  "la",
  "pe",
  "si",
  "care",
  "este",
  "sunt",
  "azi",
  "usa",
  "ușa",
  "etaj",
  "etajul",
  "oprit",
  "merge",
  "lucreaza",
  "lucrează",
  "pentru",
  "acolo",
  // ru
  "ул",
  "улица",
  "лифт",
  "лифта",
  "дом",
  "подъезд",
  "не",
  "на",
  "по",
  "что",
  "это",
  "сегодня",
  "дверь",
  "этаж",
  "стоит",
  "работает",
  "для",
  "там",
  // en
  "the",
  "and",
  "street",
  "door",
  "floor",
  "stopped",
  "works",
  "today",
  "for",
  "with",
]);

export function matchWords(text: string): string[] {
  const words = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => (/^\p{N}+$/u.test(w) ? w.length >= 2 : w.length >= 3) && !STOP.has(w));
  return [...new Set(words)].slice(0, 8);
}

/** A lift code in free text ("L-000123", "l 123", "L123"), normalized to `L-000123`. */
export function liftCodeIn(text: string): string | null {
  const match = /(?:^|[^\p{L}\p{N}])L[\s-]?(\d{1,9})(?![\p{L}\p{N}])/iu.exec(text);
  return match ? `L-${match[1]!.padStart(6, "0")}` : null;
}
