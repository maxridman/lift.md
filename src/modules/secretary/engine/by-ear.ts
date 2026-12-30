import { foldText, normalizeCompanyName } from "@/modules/companydir";

/**
 * Finding a client or an address by what speech recognition heard (ADR-123).
 * Pure. A name said in Russian, written in Romanian and heard with a mistake
 * must still meet: both sides are turned to Latin, letters that sound alike
 * become one, and words are compared by how many letters differ. A number must
 * match exactly: number 12 is not number 14.
 */
export interface Candidate<T> {
  item: T;
  /** Everything the record may be called, best name first. */
  names: readonly string[];
}
export interface Heard<T> {
  item: T;
  /** 0 to 1. */
  score: number;
}
export type Verdict = "one" | "several" | "none";

const SOUNDS: readonly (readonly [RegExp, string])[] = [
  [/sch|sh/g, "s"],
  [/tch|ch/g, "c"],
  [/kh/g, "h"],
  [/ph/g, "f"],
  [/ts|tz/g, "t"],
  [/ck|q/g, "k"],
  [/x/g, "ks"],
  [/c/g, "k"],
  [/w/g, "v"],
  [/[yj]/g, "i"],
  [/z/g, "s"],
  [/i([aeou])/g, "$1"],
  [/(.)\1+/g, "$1"],
];

/** A word as it sounds: "Lifteh" and "Liftekh" are the same. Numbers stay as they are. */
export function soundOf(word: string): string {
  if (/^\d/.test(word)) return word.replace(/^0+(?=\d)/, "");
  return SOUNDS.reduce((w, [from, to]) => w.replace(from, to), word);
}

/**
 * "Bulevardul Dacia", "бульвар Дачия" and "bd. Dacia" are one street: these
 * words tell nothing. Whole words only: Scarlat and Orașului are street names.
 */
const ADDRESS_NOISE: ReadonlySet<string> = new Set(
  [
    "str strada strazii strazi street ul ulitsa ulitse ulitsu ulitsi",
    "bd bdul blvd bul bulevard bulevardul bulevardului boulevard bulvar bulvare bulvara bulvaru",
    "sos soseaua sosea soselei shosse prospekt prospekte prospekta avenue",
    "aleea aleii alleia allee piata pietei ploschad ploschadi stradela stradelei pereulok pereulke",
    "nr numar numarul number nomer dom dome doma mun or oras orasul gorod gorode",
    "sc scara scarii scari entrance intrarea podezd podezde podezda bl bloc blocul korpus korpuse",
    "lift liftul lifta lifte na po pe la din",
  ].flatMap((line) => line.split(" ")),
);

/** An address without the words around its name and numbers; as it was if nothing else is left. */
function plainAddress(text: string): string {
  // "str.Dacia" is two words.
  const words = foldText(text.replaceAll(/\.(?=\p{L}{3})/gu, ". ")).split(" ");
  const kept = words.filter((w) => !ADDRESS_NOISE.has(w));
  return (kept.length > 0 ? kept : words).join(" ");
}

const wordsOf = (text: string): string[] =>
  normalizeCompanyName(text)
    // "12a" and "12 a", "bl3" and "bl 3" are written both ways.
    .replace(/(\d)(?=\p{L})|(\p{L})(?=\d)/gu, "$& ")
    .split(" ")
    .filter(Boolean)
    .map(soundOf)
    .filter(Boolean);

/** Letters to change, add or drop to turn one word into the other. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const swap = row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min(swap, row[j]! + 1, next[j - 1]! + 1));
    }
    row = next;
  }
  return row[b.length]!;
}

function alike(a: string, b: string): number {
  if (a === b) return 1;
  if (/^\d/.test(a) || /^\d/.test(b)) return 0;
  const longest = Math.max(a.length, b.length);
  // A long length gap can't score above the floor: skip the work.
  if (Math.abs(a.length - b.length) / longest > 0.5) return 0;
  return 1 - distance(a, b) / longest;
}

const WORD_FLOOR = 0.6;

/** Common words ("asociatia", "bloc") say little about which one is meant; rare ones a lot. */
function weights(all: readonly (readonly string[])[]): (word: string) => number {
  const seen = new Map<string, number>();
  for (const words of all) for (const w of new Set(words)) seen.set(w, (seen.get(w) ?? 0) + 1);
  return (word) => Math.log(2 + all.length / (seen.get(word) ?? 1));
}

function scoreOf(
  said: readonly string[],
  name: readonly string[],
  weigh: (word: string) => number,
): number {
  if (said.length === 0 || name.length === 0) return 0;
  // Another number is another house, however alike the rest is.
  if (said.some((w) => /^\d/.test(w) && !name.includes(w))) return 0;
  let got = 0;
  let of = 0;
  for (const word of said) {
    const best = name.reduce((most, w) => Math.max(most, alike(word, w)), 0);
    const weight = weigh(word);
    of += weight;
    if (best >= WORD_FLOOR) got += best * weight;
  }
  const whole = alike(said.join(""), name.join(""));
  // Words the person left out cost a little, so an exact name beats a longer one.
  const extra = Math.max(0, name.length - said.length) * 0.01;
  return Math.max(got / of - Math.min(extra, 0.05), whole);
}

const FOUND = 0.62;
const CLEAR_LEAD = 0.08;

/**
 * The records that sound like what was said, best first, how many there are,
 * and whether one of them stands out. With `address`, words such as "street"
 * and "boulevard" don't count.
 */
export function findByEar<T>(
  said: string,
  candidates: readonly Candidate<T>[],
  { limit = 5, address = false }: { limit?: number; address?: boolean } = {},
): { verdict: Verdict; count: number; found: Heard<T>[] } {
  const read = (text: string) => wordsOf(address ? plainAddress(text) : text);
  const words = read(said);
  const heard = candidates.map((c) => ({ item: c.item, names: c.names.map(read) }));
  const weigh = weights(heard.map((h) => h.names.flat()));
  const all = heard
    .map((h) => ({
      item: h.item,
      score: h.names.reduce((most, name) => Math.max(most, scoreOf(words, name, weigh)), 0),
    }))
    .filter((h) => h.score >= FOUND)
    .sort((a, b) => b.score - a.score);
  const found = all.slice(0, limit);
  const count = all.length;
  const [first, second] = found;
  if (!first) return { verdict: "none", count, found };
  const clear = !second || first.score - second.score >= CLEAR_LEAD;
  return { verdict: clear ? "one" : "several", count, found };
}
