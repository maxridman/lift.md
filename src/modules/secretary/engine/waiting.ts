import type { CallLocale } from "./limits";

/**
 * What she says while she looks something up (ADR-123). Pure. Said by the
 * code, so the caller never waits in silence. Several, because the same words
 * before every answer sound like a machine.
 */
const SOON: Record<CallLocale, readonly string[]> = {
  ro: ["Stați să văd. ", "Imediat. ", "Așa, ia să vedem. ", "Mă uit acum. ", "O clipă. "],
  ru: ["Сейчас гляну. ", "Так, минутку. ", "Угу, смотрю. ", "Сейчас скажу. ", "Так, посмотрим. "],
  en: ["Let me see. ", "Just a second. ", "Right, looking. ", "Let me check. ", "One moment. "],
};
const LATER: Record<CallLocale, readonly string[]> = {
  ro: ["Mai caut puțin. ", "Durează un pic, sunt aici. "],
  ru: ["Ещё ищу. ", "Чуть дольше обычного, я здесь. "],
  en: ["Still looking. ", "Taking a little longer, I'm here. "],
};

/** For the call's nth question: words for a short wait, then for a long one. */
export function fillersFor(locale: CallLocale, question: number): readonly [string, string] {
  const pick = (list: readonly string[]) => list[question % list.length]!;
  return [pick(SOON[locale]), pick(LATER[locale])];
}

/** Her earlier answer without these words: the model must not take them for its own habit. */
export function withoutFillers(answer: string, locale: CallLocale): string {
  const phrases = [...SOON[locale], ...LATER[locale]].map((p) => p.trim());
  let rest = answer.trim();
  for (;;) {
    const said = phrases.find((p) => rest.startsWith(p));
    if (!said) return rest;
    rest = rest.slice(said.length).trimStart();
  }
}
