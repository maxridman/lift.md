/**
 * Pure rules of writing mail (ADR-065, M9 phase 6): recipients and subjects
 * of replies and forwards, the plain text people type turned into HTML,
 * signatures with their placeholders, and the quoted original. No I/O and no
 * Node-only APIs: the compose form uses these in the browser too.
 */
import { normalizeAddress, UNSAFE_CHARS } from "./rules";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const LINK = /https?:\/\/[^\s<>"']+/g;
/** Punctuation that ends a sentence, not an address. */
const TRAILING = /[.,;:!?)\]}]+$/;

function linkLine(line: string): string {
  let out = "";
  let from = 0;
  for (const m of line.matchAll(LINK)) {
    const url = m[0].replace(TRAILING, "");
    out += escapeHtml(line.slice(from, m.index));
    out += `<a href="${escapeHtml(url)}">${escapeHtml(url)}</a>`;
    from = m.index + url.length;
  }
  return out + escapeHtml(line.slice(from));
}

/** Typed text as HTML: escaped, line breaks kept, web addresses clickable. */
export function textToHtml(text: string): string {
  return text.replace(/\r\n?/g, "\n").split("\n").map(linkLine).join("<br>\n");
}

const RE_PREFIX = /^\s*(re|aw|ответ|отв)\s*(\[\d+\])?\s*:/i;
const FWD_PREFIX = /^\s*(fwd?|wg|пересл)\s*:/i;
const MAX_SUBJECT = 1000;

/** One header line: no control or direction-override characters, at most 1000 characters. */
export function cleanLine(value: string, max = MAX_SUBJECT): string {
  return value.replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

export function replySubject(subject: string): string {
  const s = cleanLine(subject);
  return RE_PREFIX.test(s) ? s : cleanLine(`Re: ${s}`);
}

export function forwardSubject(subject: string): string {
  const s = cleanLine(subject);
  return FWD_PREFIX.test(s) ? s : cleanLine(`Fwd: ${s}`);
}

/** An address a message can be sent to: like `normalizeAddress`, without list separators or groups. */
export function recipientAddress(value: string): string | null {
  const a = normalizeAddress(value);
  return a && !/[,;:()[\]\\]/.test(a) && a.length <= 254 ? a : null;
}

/**
 * What a person typed or pasted into an address field: addresses separated by
 * commas, semicolons, spaces or lines, also as `Name <address>`. What isn't an
 * address comes back in `invalid`, so the form can say so.
 */
export function parseRecipients(text: string): { addresses: string[]; invalid: string[] } {
  const addresses: string[] = [];
  const invalid: string[] = [];
  // "Popescu, Ion" <ion@x.md>: a quoted name may hold the separator.
  for (const chunk of text.replace(/"[^"\n]*"/g, " ").split(/[,;\n\r]+/)) {
    const part = chunk.trim();
    if (!part) continue;
    const bracketed = /<([^<>]*)>/.exec(part)?.[1];
    const words = bracketed === undefined ? part.split(/\s+/) : [bracketed];
    for (const word of words) {
      const a = recipientAddress(word);
      if (!a) invalid.push(word);
      else if (!addresses.includes(a)) addresses.push(a);
    }
  }
  return { addresses, invalid };
}

export interface SourceMessage {
  direction: "in" | "out";
  participants: readonly { role: string; address: string }[];
}

/**
 * Who a reply goes to. An answer to a received message goes to its Reply-To,
 * or else its sender; an answer to one's own message goes on to the people it
 * was sent to. "All" adds the other recipients. The mailbox itself is left
 * out, unless it is the only one (a note to oneself).
 */
export function replyRecipients(
  source: SourceMessage,
  ownAddress: string,
  all: boolean,
): { to: string[]; cc: string[] } {
  const own = ownAddress.toLowerCase();
  const of = (role: string) =>
    source.participants
      .filter((p) => p.role === role)
      .flatMap((p) => recipientAddress(p.address) ?? []);
  const unique = (list: string[], not: readonly string[] = []) =>
    [...new Set(list)].filter((a) => a !== own && !not.includes(a));

  const replyTo = of("reply_to");
  const sender = replyTo.length > 0 ? replyTo : of("from");
  const first = source.direction === "out" ? of("to") : sender;
  const to = unique(all && source.direction === "in" ? [...first, ...of("to")] : first);
  if (to.length === 0 && first.length > 0) to.push(first[0]!);
  return { to, cc: all ? unique(of("cc"), to) : [] };
}

export interface SignatureValues {
  name: string;
  email: string;
  phone: string | null;
}

const HTML_TAG = /<\/?[a-z][a-z0-9]*(\s[^<>]*)?\/?>/i;
/** Tags that lay out lines themselves; without one, typed line breaks count. */
const LAYOUT_TAG = /<(br|p|div|table|tr|td|ul|ol|li|h[1-6]|blockquote|hr)\b/i;
const PLACEHOLDER = /\{(name|email|phone)\}/g;
type Placeholder = keyof SignatureValues;

/**
 * A signature's source (plain text, or HTML pasted from Gmail) with {name},
 * {email} and {phone} filled in, as HTML. The values are escaped; the caller
 * sanitizes the result. Without layout tags its lines stay lines, and a line
 * about a value the address lacks (no phone) is left out.
 */
export function fillSignature(source: string, values: SignatureValues): string {
  const value = (key: string) => values[key as Placeholder] ?? "";
  if (LAYOUT_TAG.test(source)) {
    return source.replace(PLACEHOLDER, (_, key: string) => escapeHtml(value(key)));
  }
  const lines = source
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .filter((line) => ![...line.matchAll(PLACEHOLDER)].some((m) => !value(m[1]!)));
  if (HTML_TAG.test(source)) {
    return lines
      .map((line) => line.replace(PLACEHOLDER, (_, key: string) => escapeHtml(value(key))))
      .join("<br>\n");
  }
  const text = lines.map((line) => line.replace(PLACEHOLDER, (_, key: string) => value(key)));
  return textToHtml(text.join("\n").trim());
}

/** Our own Message-ID, the same on every attempt, so a repeat finds the first one in Gmail. */
export function outgoingMessageId(id: string, mailboxAddress: string): string {
  const domain = mailboxAddress.split("@")[1] ?? "lift.md";
  return `<mail-out-${id}@${domain}>`;
}

/** The chain a mail program threads by: the source's references, then the source itself. */
export function referencesOf(headers: Readonly<Record<string, string>>): {
  inReplyTo: string | null;
  references: string[];
} {
  const ids = (value: string | undefined) => value?.match(/<[^<>\s]{3,900}>/g) ?? [];
  const inReplyTo = ids(headers["message-id"])[0] ?? null;
  const chain = ids(headers.references);
  const before = chain.length > 0 ? chain : ids(headers["in-reply-to"]);
  // The first and the latest matter; a long thread's middle is dropped.
  const kept = before.length > 20 ? [before[0]!, ...before.slice(-19)] : before;
  return {
    inReplyTo,
    references: [...new Set(inReplyTo ? [...kept, inReplyTo] : kept)],
  };
}

export interface QuotedMessage {
  from: string;
  to: string;
  cc: string;
  subject: string;
  /** Already formatted (dd.MM.yyyy HH:mm): people read the quote in any language. */
  sentAt: string;
  text: string;
  /** Sanitized HTML as stored, remote images still as `data-remote-src`. */
  html: string | null;
}

/** How stored HTML names a picture that came inside the message (service/html.ts). */
export const cidAttribute = (contentId: string) => ` data-cid="${escapeHtml(contentId)}"`;

/** Stored HTML made sendable: remote images load again; pictures inside the message only on a forward. */
export function quotableHtml(html: string, inline: ReadonlySet<string> = new Set()): string {
  const travelling = new Set([...inline].map(escapeHtml));
  return html
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const cid = /\sdata-cid="([^"]*)"/i.exec(tag)?.[1];
      if (cid === undefined) return tag;
      return travelling.has(cid) ? tag.replace(/\sdata-cid="/i, ' src="cid:') : "";
    })
    .replace(/\sdata-remote-src="/gi, ' src="');
}

export interface BodyInput {
  kind: "new" | "reply" | "reply_all" | "forward";
  body: string;
  signatureHtml: string | null;
  /** The signature as text, for the plain part. */
  signatureText: string | null;
  quote: QuotedMessage | null;
  /** Content ids of the pictures that travel with a forward. */
  inline?: ReadonlySet<string>;
}

const QUOTE_STYLE = "margin:0 0 0 8px;padding-left:8px;border-left:2px solid #ccc";

/** The message's two parts: what was typed, the signature, then the original. */
export function buildBody(input: BodyInput): { text: string; html: string } {
  const text = [input.body.replace(/\r\n?/g, "\n").trimEnd()];
  const html = [`<div>${textToHtml(input.body.trimEnd())}</div>`];
  if (input.signatureHtml) {
    html.push(`<br>\n<div>${input.signatureHtml}</div>`);
    if (input.signatureText) text.push(`-- \n${input.signatureText}`);
  }
  const q = input.quote;
  if (q) {
    const original = q.html ? quotableHtml(q.html, input.inline) : textToHtml(q.text);
    if (input.kind === "forward") {
      const head = [
        "---------- Forwarded message ---------",
        `From: ${q.from}`,
        `Date: ${q.sentAt}`,
        `Subject: ${q.subject}`,
        `To: ${q.to}`,
        ...(q.cc ? [`Cc: ${q.cc}`] : []),
      ];
      text.push(`${head.join("\n")}\n\n${q.text}`);
      html.push(`<br>\n<div>${head.map(escapeHtml).join("<br>\n")}</div>\n<br>\n${original}`);
    } else {
      const intro = `${q.sentAt}, ${q.from}:`;
      const quoted = q.text.split("\n").map((line) => (line ? `> ${line}` : ">"));
      text.push(`${intro}\n${quoted.join("\n")}`);
      html.push(
        `<br>\n<div>${escapeHtml(intro)}</div>\n<blockquote style="${QUOTE_STYLE}">${original}</blockquote>`,
      );
    }
  }
  return { text: text.join("\n\n"), html: html.join("\n") };
}
