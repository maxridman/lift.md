/**
 * Short legal forms for the client form (`legal_form` holds at most 20
 * characters, e.g. SRL, ÎI, APC). The state register writes them in full
 * ("Societate cu răspundere limitată"); this maps the common ones. Pure.
 */
const fold = (raw: string) =>
  raw
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const SHORT_FORMS: readonly [RegExp, string][] = [
  [/^societate\w* cu r\w+ limitat/, "SRL"],
  [/^societate\w* pe actiuni/, "SA"],
  [/^societate\w* in nume colectiv/, "SNC"],
  [/^societate\w* in comandita/, "SC"],
  [/^(intreprindere\w* individual|intreprinzator\w* individual)/, "ÎI"],
  [/^gospodari\w* taraneasc/, "GȚ"],
  [/^intreprindere\w* de stat/, "ÎS"],
  [/^intreprindere\w* municipal/, "ÎM"],
  [/^cooperativ\w* de productie/, "CP"],
  [/^asociati\w* obsteasc/, "AO"],
  [/^asociati\w* proprietarilor/, "APC"],
];

/** The short form of a register legal form, the form itself if short, else null. */
export function shortLegalForm(form: string | null | undefined): string | null {
  if (!form) return null;
  const folded = fold(form);
  for (const [re, short] of SHORT_FORMS) if (re.test(folded)) return short;
  const trimmed = form.trim();
  return trimmed.length > 0 && trimmed.length <= 20 ? trimmed : null;
}

/** Same text for the "differs from register" note: spaces and case are ignored. */
export function sameText(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string | null | undefined) =>
    (v ?? "").normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("ro");
  return norm(a) === norm(b);
}
