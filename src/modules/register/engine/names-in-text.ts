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
 * Romanian letters. A name of one word counts only beside a legal form
 * ("Drive SRL"): alone, a common word would match a part's description.
 */
export function holdsName(text: string, names: readonly string[]): boolean {
  const said = ` ${wordsOf(text).join(" ")} `;
  return names.some((name) => {
    const words = wordsOf(name).filter((w) => !FORMS.has(w));
    if (words.length > 1) return said.includes(` ${words.join(" ")} `);
    const [word] = words;
    return [...FORMS].some(
      (form) => word && (said.includes(` ${word} ${form} `) || said.includes(` ${form} ${word} `)),
    );
  });
}
