import type { CallLocale } from "./limits";

/** Telling words; those that both languages have ("a", "in", "are", "am") are left out. */
const ENGLISH = new Set(
  "the is was were has have had of and to for from with they their there this that not you it".split(
    " ",
  ),
);
const ROMANIAN = new Set(
  "și si în de la cu pe nu este e sunt au din pentru că ca să sa mai lei zile luna".split(" "),
);
/** Fewer telling words than this in a sentence say nothing either way. */
const ENOUGH = 2;

const countOf = (words: readonly string[], known: ReadonlySet<string>) =>
  words.filter((w) => known.has(w)).length;

function isOther(sentence: string, locale: CallLocale): boolean {
  const cyrillic = sentence.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
  const latin = sentence.match(/\p{Script=Latin}/gu)?.length ?? 0;
  const words = sentence.toLowerCase().match(/\p{L}+/gu) ?? [];
  const english = countOf(words, ENGLISH);
  const romanian = countOf(words, ROMANIAN);
  // Names are in Latin letters in every language, so the letters alone don't tell.
  if (locale === "ru") return latin > cyrillic && english + romanian >= ENOUGH;
  if (cyrillic > latin) return true;
  return locale === "ro"
    ? english >= ENOUGH && english > romanian
    : romanian >= ENOUGH && romanian > english;
}

/**
 * Whether any sentence of an answer was in another language than the call
 * (ADR-123). Pure, for the log only: nothing said is kept, so this is how a
 * slip into English shows. Each sentence by itself, as she may start right.
 */
export function otherLanguage(answer: string, locale: CallLocale): boolean {
  return answer.split(/(?<=[.!?])\s+/u).some((sentence) => isOther(sentence, locale));
}
