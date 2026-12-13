/**
 * Search form of company names from the ASP register. Pure: the import stores
 * `name_norm`, and the search runs the same function on the query, so both
 * sides always agree (no SQL `unaccent` needed). Cyrillic is transliterated
 * to Latin, so one column and one trigram index serve both scripts.
 */

const CYRILLIC_TO_LATIN: Readonly<Record<string, string>> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "j",
  з: "z",
  и: "i",
  й: "i",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "h",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "sch",
  ъ: "",
  ы: "i",
  ь: "",
  э: "e",
  ю: "iu",
  я: "ia",
  і: "i",
  ї: "i",
  є: "e",
  ґ: "g",
};

/**
 * Legal-form phrases removed anywhere in a folded name (lower case, Latin, no
 * diacritics). The source misspells some ("raspundre"), hence loose stems.
 */
const LEGAL_FORM_PHRASES: readonly RegExp[] = [
  // "raspundere", "raspundre", "respundere", "responsabilitate": all in the file.
  /\bsocietatea? cu r\w+ limitat\w*/g,
  /\bsocietatea? comercial\w*/g,
  /\bsocietatea? in (nume colectiv|comandita)\b/g,
  /\bintreprinzator(ul)? individual\b/g,
  /\bintreprinderea? cu capital strain\b/g,
  /\bintreprinderea? mixta\b/g,
  /\bsocietatea? pe actiuni\b/g,
  /\bintreprinderea? individual\w*/g,
  /\bintreprinderea? de stat\b/g,
  /\bintreprinderea? municipal\w*/g,
  /\bgospodaria? taraneasc\w*( de fermier)?/g,
  /\bcooperativa? de (productie|intreprinzator|consum)\b/g,
  /\basociatia? obsteasc\w*/g,
  /\bobschestvo s ogranichennoi otvetstvennostiu\b/g,
  /\bakts\w* obschestvo\b/g,
];

/** Short forms, removed only as the first or last word of a name. */
const LEGAL_FORM_WORDS: ReadonlySet<string> = new Set([
  "srl",
  "sa",
  "ii",
  "gt",
  "is",
  "im",
  "cp",
  "ao",
  "firma",
  "compania",
  "ooo",
  "zao",
  "oao",
]);

/** Lower case, Cyrillic transliterated, diacritics and punctuation removed. */
export function foldText(raw: string): string {
  const lower = raw.normalize("NFC").toLocaleLowerCase("ro");
  let latin = "";
  for (const ch of lower) latin += CYRILLIC_TO_LATIN[ch] ?? ch;
  return latin
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/\p{Script=Cyrillic}/gu, " ") // unmapped letters, e.g. a stray "ђ"
    .replace(/\.(?=\p{L})/gu, "") // "s.r.l." becomes "srl"
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Removes legal forms, keeping the name if nothing else would be left. */
export function stripLegalForm(folded: string): string {
  let out = folded;
  for (const re of LEGAL_FORM_PHRASES) out = out.replace(re, " ");
  const words = out.split(" ").filter(Boolean);
  while (words.length > 1 && LEGAL_FORM_WORDS.has(words[0]!)) words.shift();
  while (words.length > 1 && LEGAL_FORM_WORDS.has(words.at(-1)!)) words.pop();
  const result = words.join(" ");
  return result === "" ? folded : result;
}

/** The form stored in `name_norm` and matched by trigram search. */
export function normalizeCompanyName(raw: string): string {
  return stripLegalForm(foldText(raw));
}
