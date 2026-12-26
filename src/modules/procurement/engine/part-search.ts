import { cleanText, redactIdentifiers } from "@/platform/redact";

import { CONDITIONS, type Condition, type Currency } from "./landed-cost";
import { CODE_SEPARATORS, normalizeCode } from "./safety";

/**
 * Searching the web for one part (ADR-108), pure. The model only points at
 * search results; everything shown is checked here against what the search
 * itself returned: the link, the price, the seller and whether the number is
 * really the one asked for. What can't be found in the page's text is left out.
 */

/** Web searches the model may make for one part. */
export const MAX_WEB_SEARCHES = 5;
/** Searches one person may start in a day. */
export const SEARCHES_PER_DAY = 20;
/** The same number within this many days: the earlier result is shown first. */
export const REUSE_DAYS = 7;
/** Found offers are deleted after this many days; a quote made of one stays. */
export const KEEP_DAYS = 30;
/** The first try and one more. */
export const MAX_ATTEMPTS = 2;
/** A worker holds a search this long; both model calls fit in it. */
export const LEASE_MS = 4 * 60_000;
/** A search nobody finished by then is given up. */
export const STALE_MS = 30 * 60_000;
export const MAX_CANDIDATES = 20;
/** Search results given to the second call. */
export const MAX_SOURCES = 30;

export const SEARCH_STATUSES = ["waiting", "working", "done", "failed"] as const;
export type SearchStatus = (typeof SEARCH_STATUSES)[number];
export const SEARCH_FAILURES = ["budget", "not_configured", "no_access", "unavailable"] as const;
export type SearchFailure = (typeof SEARCH_FAILURES)[number];
export const MATCHES = ["exact", "compatible", "unsure"] as const;
export type Match = (typeof MATCHES)[number];

/** One page the search returned, with the passages it was cited by. */
export interface SearchSource {
  url: string;
  title: string;
  quotes: string[];
}

export interface Candidate {
  match: Match;
  url: string;
  /** The page's real host name. */
  site: string;
  title: string;
  seller: string | null;
  country: string | null;
  /** As written on the page. */
  priceText: string | null;
  minQuantity: string | null;
  condition: Condition;
  /** What the page says, word for word. */
  quote: string | null;
}

/* The part number */

/** Read right after a number: "24V" and "10 pcs" say something else, "G01", "/2" and "-10" are part of it. */
const MEASURE =
  "[0-9]+ ?(?:V|VAC|VDC|AC|DC|A|W|KW|HZ|MM|CM|M|KG|PCS?|PIECES?|UNITS?|SETS?|BUC|ШТ|件|个)(?![A-Z0-9])";
const GLUED = "[/._\\\\\\-\\u2010-\\u2014]*[\\p{L}0-9]";
const VERSION = `[\\s\\u00a0]+(?!${MEASURE})(?:[A-Z]{0,2}[0-9]{1,3})(?![\\p{L}0-9])`;
const escape = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Between two signs of a number; "KX 1 pc" is KX and a quantity, not KX1. */
const BETWEEN = `(?:(?!\\s${MEASURE})${CODE_SEPARATORS})*`;

function numberPattern(partNumber: string): string | null {
  const plain = normalizeCode(partNumber);
  return plain && [...plain].map(escape).join(BETWEEN);
}

/** The whole number is in the text; a longer number or another version of it is not the same. */
export function hasWholeNumber(text: string, partNumber: string): boolean {
  const number = numberPattern(partNumber);
  if (!number) return false;
  return new RegExp(
    `(?<![\\p{L}0-9][/._\\-\\u2010-\\u2014]*)${number}(?!${GLUED})(?!${VERSION})`,
    "iu",
  ).test(text);
}

const COPY_WORDS =
  "(?:replac\\p{L}*|compatib\\p{L}*|equivalent|substitut\\p{L}*|alternative|instead of|cop(?:y|ies)(?!\\p{L})|аналог\\p{L}*|замен\\p{L}*|совместим\\p{L}*|înlocui\\p{L}*|inlocui\\p{L}*|echivalent\\p{L}*)";
/** 兼容 compatible, 替代 and 代用 in place of, 仿 imitation, 副厂 not the maker's. */
const SAYS_COPY = new RegExp(`(?<!\\p{L})${COPY_WORDS}|兼容|替代|代用|仿|副厂`, "iu");

/* The price */

/** RON and TRY in capitals only: "Ron" is a name, "try" a word. */
const CURRENCY_SIGNS: readonly (readonly [Currency, RegExp])[] = [
  ["USD", /(?<!\p{L})(?:US\s?\$|USD)(?!\p{L})/iu],
  ["EUR", /€|(?<!\p{L})EUR(?!\p{L})/iu],
  ["GBP", /£|(?<!\p{L})GBP(?!\p{L})/iu],
  ["CNY", /(?<!\p{L})(?:CN\s?¥|CNY|RMB)(?!\p{L})/iu],
  ["MDL", /(?<!\p{L})MDL(?!\p{L})/iu],
  ["RON", /(?<!\p{L})RON(?!\p{L})|\d\s?ron(?!\p{L})/u],
  ["TRY", /₺|(?<!\p{L})TRY(?!\p{L})/u],
];
const SPACES = /[\s\u00a0\u2009\u202f]+/g;

/** "1,250.00" to hundredths; null when it can be read two ways ("1,250"). */
function minorOf(number: string): bigint | null {
  const match = /^(\d{1,3}(?:([ .,])\d{3})(?:\2\d{3})*|\d+)(?:([.,])(\d{1,2}))?$/.exec(number);
  if (!match) return null;
  const [, whole = "", thousands, decimal, cents = ""] = match;
  if (thousands && thousands === decimal) return null;
  if (thousands && thousands !== " " && !decimal) return null;
  return BigInt(whole.replaceAll(/[ .,]/g, "")) * 100n + BigInt(cents.padEnd(2, "0"));
}

/** The currencies a text names. */
export const currenciesIn = (text: string): Currency[] =>
  CURRENCY_SIGNS.filter(([, sign]) => sign.test(text)).map(([code]) => code);

/** A bare "$" is a US dollar only where the text around it says so; HK$ and A$ never are. */
const BARE_SIGNS: readonly (readonly [Currency, RegExp])[] = [
  ["USD", /(?<!\p{L})\$/u],
  ["CNY", /(?<!\p{L})[¥￥]/u],
];

/** "/pc", "per piece" and the like say nothing about the currency. */
const PER_PIECE =
  /(?:\/|per|за|pe)?\s*(?:pcs?|pieces?|units?|each|ea|sets?|шт\p{L}*|buc\p{L}*|件|个|套)(?!\p{L})\.?/giu;

/** The one currency of a price: its own, or `around` when nothing in the price speaks against it. */
function currencyOf(text: string, around: Currency | null): Currency | null {
  const own = currenciesIn(text);
  if (own.length > 0) return own.length === 1 ? own[0]! : null;
  const bare = BARE_SIGNS.find(([, sign]) => sign.test(text));
  if (bare) return bare[0] === around ? around : null;
  return /\p{Sc}|\p{L}/u.test(text.replace(PER_PIECE, "")) ? null : around;
}

/**
 * The amount and currency of a price as written, for the quote form. Null when
 * either is unclear: a range, two currencies, or a bare "$" or number unless
 * `around` tells the only currency the whole text names.
 */
export function readPrice(
  text: string,
  around: Currency | null = null,
): { minor: bigint; currency: Currency } | null {
  const currency = currencyOf(text, around);
  const numbers = text.replace(SPACES, " ").match(/\d(?:[\d.,]| (?=\d{3}(?!\d)))*/g) ?? [];
  if (!currency || numbers.length !== 1) return null;
  const minor = minorOf(numbers[0]!.replace(/[.,]$/, ""));
  return minor === null || minor === 0n ? null : { minor, currency };
}

/* The link */

const MAX_URL = 500;

/** An https page on a public site, and that site's name; null for anything else. */
export function safeLink(link: string): { url: string; site: string } | null {
  if (!URL.canParse(link)) return null;
  const url = new URL(link);
  const host = url.hostname;
  const isPublic = /\.[a-z][a-z0-9-]*$/i.test(host);
  if (url.protocol !== "https:" || url.username || url.password || url.port || !isPublic)
    return null;
  return url.href.length > MAX_URL ? null : { url: url.href, site: host.replace(/^www\./, "") };
}

/* What the model said, against what the search returned */

const MAX_FIELD = 200;
const MAX_QUOTE = 600;
export const plain = (text: string) => text.replace(SPACES, " ").trim();
export const record = (v: unknown) =>
  typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;

/** The value when it stands in the text as it is, not inside a longer word, number or range. */
export function written(value: unknown, text: string): string | null {
  if (typeof value !== "string") return null;
  const wanted = plain(value);
  if (!wanted || wanted.length > MAX_FIELD) return null;
  const at = [...wanted].map(escape).join("");
  // "250 USD" and "US$ 1" are only pieces of "1 250 USD" and "US$ 1 250".
  const before = /^\d{3}(?!\d)/.test(wanted) ? "(?<![0-9] )" : "";
  const after = /(?<![\d.,])\d{1,3}$/.test(wanted) ? "(?! [0-9]{3}(?![0-9]))" : "";
  const found = new RegExp(
    `(?<![\\p{L}0-9]|[0-9][.,])${before}${at}${after}(?![\\p{L}0-9]|[.,][0-9])(?!\\s*[-~\\u2013]\\s*\\p{Sc}?\\s*[0-9])`,
    "iu",
  ).exec(text);
  return found ? wanted : null;
}

const SAYS_ORIGINAL = /(?<!\p{L})(?:original|genuine|оригинал)|原装|原厂|正品/iu;
const SAYS_NOT_ORIGINAL =
  /(?:not|non|isn'?t|nu\s+e(?:ste)?|не)[\s-]*(?:an?\s+)?(?:original|genuine|оригинал)|非原/iu;

export function conditionOf(said: unknown, text: string): Condition {
  const condition = CONDITIONS.find((c) => c === said) ?? "unknown";
  if (condition !== "new_original") return condition;
  return SAYS_ORIGINAL.test(text) && !SAYS_NOT_ORIGINAL.test(text) ? condition : "unknown";
}

function matchOf(
  said: Record<string, unknown>,
  passages: readonly string[],
  partNumber: string | null,
): Match {
  if (said.relation === "compatible") return "compatible";
  const named = partNumber && passages.some((p) => hasWholeNumber(p, partNumber));
  if (said.relation !== "same" || !named) return "unsure";
  const isCopy = said.condition === "new_compatible" || passages.some((p) => SAYS_COPY.test(p));
  return isCopy ? "compatible" : "exact";
}

/** The passage to show: the one with the price, else the first. */
function quoteOf(quotes: readonly string[], price: string | null): string | null {
  const cleaned = quotes.map(plain).filter(Boolean);
  const best = price ? cleaned.find((q) => written(price, q)) : undefined;
  const quote = best ?? cleaned[0];
  return quote ? cleanText(quote, MAX_QUOTE) : null;
}

function checkOne(
  raw: unknown,
  { sources, partNumber }: { sources: readonly SearchSource[]; partNumber: string | null },
): Candidate | null {
  const said = record(raw);
  const source = typeof said?.source === "number" ? sources[said.source - 1] : undefined;
  const link = source && safeLink(source.url);
  if (!said || !source || !link) return null;
  // Passages stay apart: nothing may be read across two of them.
  const passages = [source.title, ...source.quotes].map(plain);
  const text = passages.join("\n");
  const priceText = written(said.price, text);
  return {
    ...link,
    match: matchOf(said, passages, partNumber),
    title: cleanText(plain(source.title), MAX_FIELD) || link.site,
    seller: written(said.seller, text),
    country: written(said.country, text),
    // A price has digits; "contact us" is no price.
    priceText:
      priceText && /\d/.test(priceText) && /\p{Sc}|\p{L}/u.test(priceText) ? priceText : null,
    minQuantity: written(said.minQuantity, text),
    condition: conditionOf(said.condition, text),
    quote: quoteOf(source.quotes, priceText),
  };
}

/** The model's list, checked; null when it isn't a list at all. */
export function checkCandidates(
  output: unknown,
  context: { sources: readonly SearchSource[]; partNumber: string | null },
): Candidate[] | null {
  const list = record(output)?.candidates;
  if (!Array.isArray(list)) return null;
  const found = list.flatMap((raw: unknown) => checkOne(raw, context) ?? []);
  const once = [...new Map(found.toReversed().map((c) => [c.url, c])).values()].reverse();
  return once
    .toSorted((a, b) => MATCHES.indexOf(a.match) - MATCHES.indexOf(b.match))
    .slice(0, MAX_CANDIDATES);
}

/* What leaves the CRM */

export interface PartQuery {
  partName: string;
  partNumber: string | null;
  make: string | null;
  model: string | null;
  note: string | null;
}
export type OutgoingProblem = {
  path: keyof PartQuery;
  code: "part_search_vague" | "part_search_private";
};

/** A company's legal form or a street: neither belongs in a part's description. */
const NAMES_SOMEONE =
  /(?<![\p{L}0-9])(?:(?:SRL|APLP|ASLP|CCL|ООО|ОАО|ЗАО|ЖСК|strada|bulevardul|улица|бульвар|проспект)(?![\p{L}0-9])|S\.\s?R\.\s?L|(?:str|bd|ул)\.|(?:str|ул)\s+\p{L})/iu;
/** A phone, a 13-digit IDNO or IDNP, or an IBAN, alone in the part number's field. */
const IDENTIFIER =
  /^(?:(?:\+|00)[0-9 ()./-]{8,}|[012](?:[ .-]?[0-9]){12}|MD[0-9]{2}[ A-Z0-9]{20,})$/i;
/** A phone after other words, also written the local way: 069 123 456. */
export const PHONE =
  /\+[0-9][0-9 ()./-]{7,}|(?<![\p{L}0-9])0[267][0-9](?:[ .-]?[0-9]){6}(?![\p{L}0-9])/u;

/**
 * Why a search can't be sent. An elevator's code, a contact, an address, a
 * company or an IDNO never leaves; the part number may be a long run of
 * digits, so there only whole identifiers are looked for. Clients by name:
 * the service (`mentionsClient`).
 */
export function outgoingProblems(
  query: PartQuery,
  deps: { liftCodes: (text: string) => readonly string[] },
): OutgoingProblem[] {
  const code = normalizeCode(query.partNumber);
  const isPrivate = (path: keyof PartQuery) => {
    const text = query[path];
    if (!text) return false;
    if (deps.liftCodes(text).length > 0) return true;
    if (NAMES_SOMEONE.test(text)) return true;
    if (path === "partNumber") return IDENTIFIER.test(text.trim()) || PHONE.test(text);
    return redactIdentifiers(text) !== text;
  };
  const fields = ["partName", "partNumber", "make", "model", "note"] as const;
  const problems = fields
    .filter(isPrivate)
    .map((path): OutgoingProblem => ({ path, code: "part_search_private" }));
  const vague = !code && !(query.make && query.model);
  return vague && problems.length === 0
    ? [{ path: "partNumber", code: "part_search_vague" }]
    : problems;
}
