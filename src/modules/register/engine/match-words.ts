/**
 * The words of a free-text lift description worth matching (M5 picker):
 * letters or digits, at least 3 letters, without the common words of a
 * field report in Romanian, Russian or English. Romanian diacritics are
 * folded ("Vodă" is "voda"), as the database side folds them too
 * (`FOLD_FROM`/`FOLD_TO`). A number counts from 2 digits, or from 1 digit
 * next to a word ("Cuza Vodă 1", "scara 1"). At most 8.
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
  "stationeaza",
  "stationat",
  "defect",
  "defectat",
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
  const words = foldRo(text.toLowerCase())
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w));
  const named = words.some((w) => !/^\p{N}+$/u.test(w) && w.length >= 3);
  const kept = words.filter((w) => (/^\p{N}+$/u.test(w) ? w.length >= 2 || named : w.length >= 3));
  return [...new Set(kept)].slice(0, 8);
}

/** Romanian letters with diacritics and their plain forms, both cases (SQL `translate`). */
export const FOLD_FROM = "ăâîșşțţĂÂÎȘŞȚŢ";
export const FOLD_TO = "aaissttAAISSTT";

/** "Vodă" to "Voda": only the Romanian letters, so Cyrillic ("й") is left alone. */
export function foldRo(text: string): string {
  let out = "";
  for (const ch of text) {
    const at = FOLD_FROM.indexOf(ch);
    out += at >= 0 ? FOLD_TO[at] : ch;
  }
  return out;
}

/** A lift code in free text ("L-000123", "l 123", "L123"), normalized to `L-000123`. */
export function liftCodeIn(text: string): string | null {
  const match = /(?:^|[^\p{L}\p{N}])L[\s-]?(\d{1,9})(?![\p{L}\p{N}])/iu.exec(text);
  return match ? `L-${match[1]!.padStart(6, "0")}` : null;
}
