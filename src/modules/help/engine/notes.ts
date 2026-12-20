import { HELP_LOCALES, type HelpLocale } from "./article";

/**
 * Company notes on a help article (ADR-100 step 6): plain text written in the
 * CRM by an administrator, in one or more languages, shown under the article
 * as "Company Rules". Pure helpers: no I/O.
 */
export type NoteText = Partial<Record<HelpLocale, string>>;

export const NOTE_STATUSES = ["active", "archived"] as const;
export type NoteStatus = (typeof NOTE_STATUSES)[number];

export const MAX_NOTE = 4000;
/** Active notes on one article; more would bury the article itself. */
export const MAX_NOTES_PER_ARTICLE = 20;

/** The written languages only, trimmed. */
export function cleanNote(text: NoteText): NoteText {
  const out: NoteText = {};
  for (const l of HELP_LOCALES) {
    const v = text[l]?.trim();
    if (v) out[l] = v;
  }
  return out;
}

/** The text in the reader's language, else Romanian, else any written one. */
export function noteText(text: NoteText, locale: HelpLocale): string {
  return (
    text[locale]?.trim() ||
    text.ro?.trim() ||
    HELP_LOCALES.map((l) => text[l]?.trim()).find(Boolean) ||
    ""
  );
}

export type LinkPart =
  { kind: "text"; text: string } | { kind: "link"; text: string; href: string };

const URL_PATTERN = /https?:\/\/[^\s<>"]+/g;
/** Punctuation that ends a sentence, not the address. */
const TRAILING = /[.,;:!?)\]}'»”]+$/;

/** Splits text into plain parts and http(s) links, so the UI never renders HTML. */
export function linkParts(text: string): LinkPart[] {
  const parts: LinkPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    const raw = match[0];
    const url = raw.replace(TRAILING, "");
    const start = match.index;
    if (!safeUrl(url)) continue;
    if (start > last) parts.push({ kind: "text", text: text.slice(last, start) });
    parts.push({ kind: "link", text: url, href: url });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return mergeText(parts);
}

/** A real http(s) address without a user name or password (which could hide the true host). */
function safeUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

function mergeText(parts: LinkPart[]): LinkPart[] {
  return parts.reduce<LinkPart[]>((out, p) => {
    const prev = out.at(-1);
    if (p.kind === "text" && prev?.kind === "text") {
      return [...out.slice(0, -1), { kind: "text", text: prev.text + p.text }];
    }
    return [...out, p];
  }, []);
}
