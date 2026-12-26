import { foldRo } from "./match-words";

/** Legal forms, folded: a client is called by its name without them. */
const FORMS = new Set(
  "srl sa im ii is ong ao apc aplp acc ccl gt snc sc cp ооо оао зао".split(" "),
);

/** "S.R.L.", "Î.M.", "S. R. L": one word written with dots. */
const DOTTED = /(?<!\p{L})(?:\p{L}\.\s?)+\p{L}(?!\p{L})\.?/gu;

const wordsOf = (text: string) =>
  foldRo(text.toLowerCase())
    .replace(DOTTED, (short) => ` ${short.replaceAll(/[.\s]/g, "")} `)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/**
 * Whether the text holds one of the names, in any case and with or without
 * Romanian letters. Only names of two or more words count: a client called
 * by one common word ("Drive") would match a part's description.
 */
export function holdsName(text: string, names: readonly string[]): boolean {
  const said = ` ${wordsOf(text).join(" ")} `;
  return names.some((name) => {
    const words = wordsOf(name).filter((w) => !FORMS.has(w));
    return words.length > 1 && said.includes(` ${words.join(" ")} `);
  });
}
