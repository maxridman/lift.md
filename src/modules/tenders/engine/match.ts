/**
 * Which MTender processes become suggestions (ADR-095). Pure. MTender has no
 * subject filter, so every changed process passes through here.
 *
 * Two kinds of rule, both kept as data on the settings page:
 * - a CPV code covers itself and every code under it (`42416000-6` covers
 *   `42416xxx`), read from the main classification and every item;
 * - a keyword is a word or phrase; a word ending in `*` is a stem. It is read
 *   in the title, description, lot titles and item descriptions only (plan
 *   step 1: parties and lot descriptions gave false hits), after folding case
 *   and diacritics, and only at word boundaries ("liftier" is not "lift").
 */
import type { TenderProcess } from "./process";

export type MatchRules = { cpv: readonly string[]; keywords: readonly string[] };

export type CompiledRules = {
  cpv: readonly { code: string; prefix: string }[];
  keywords: readonly { keyword: string; pattern: RegExp }[];
};

export type MatchResult = { matched: boolean; cpv: string[]; keywords: string[] };

/** The rules a new installation starts with (plan section 2); the settings page edits them. */
export const DEFAULT_RULES: MatchRules = {
  cpv: ["42416000-6", "42419500-4", "45313000-4", "50740000-4", "50750000-7"],
  keywords: [
    "ascensor*",
    "ascensoar*",
    "lift",
    "liftul*",
    "lifturi*",
    "elevator",
    "elevatoare",
    "escalator*",
    "scara rulanta",
    "scari rulante",
    "travelator*",
    "trotuar* rulant*",
    "platform* elevatoar*",
    "platform* de ridicare",
    "лифт*",
    "эскалатор*",
    "травалатор*",
    "траволатор*",
    "подъемник*",
    "подъемн* платформ*",
    "платформ* подъемн*",
  ],
};

const CPV = /^(\d{8})(-\d)?$/;
const MIN_PREFIX = 2;

/** `50750000-7` -> `5075`: the digits that every code under it shares. */
export function cpvPrefix(code: string): string {
  const match = CPV.exec(code.trim());
  if (!match?.[1]) throw new RangeError(`not a CPV code: ${JSON.stringify(code)}`);
  const digits = match[1].replace(/0+$/, "");
  return digits.length >= MIN_PREFIX ? digits : match[1].slice(0, MIN_PREFIX);
}

/** Lower case, no diacritics (ș ş ț ţ ă â î, ё й), single spaces. */
export function foldText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function escape(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function keywordPattern(keyword: string): RegExp {
  const words = foldText(keyword)
    .split(" ")
    .filter(Boolean)
    .map((word) => (word.endsWith("*") ? `${escape(word.slice(0, -1))}\\p{L}*` : escape(word)));
  if (words.length === 0) throw new RangeError("empty keyword");
  return new RegExp(`(?<![\\p{L}\\p{N}])${words.join("[\\s,.;:/-]+")}(?![\\p{L}\\p{N}])`, "u");
}

export function compileRules(rules: MatchRules): CompiledRules {
  return {
    cpv: rules.cpv.map((code) => ({ code, prefix: cpvPrefix(code) })),
    keywords: rules.keywords.map((keyword) => ({ keyword, pattern: keywordPattern(keyword) })),
  };
}

/** The text a keyword may appear in (plan step 1 findings). */
function searchableText(process: TenderProcess): string {
  return foldText(
    [
      process.title,
      process.description ?? "",
      ...process.lots.map((lot) => lot.title),
      ...process.items.map((item) => item.description),
    ].join("\n"),
  ).replace(/\n/g, " ");
}

export function matchProcess(process: TenderProcess, rules: CompiledRules): MatchResult {
  const cpv = process.cpv.filter((code) => {
    const digits = code.slice(0, 8);
    return rules.cpv.some((rule) => digits.startsWith(rule.prefix));
  });
  const text = searchableText(process);
  const keywords = rules.keywords.filter((rule) => rule.pattern.test(text)).map((r) => r.keyword);
  return { matched: cpv.length > 0 || keywords.length > 0, cpv, keywords };
}
