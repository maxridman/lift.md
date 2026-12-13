/**
 * Pure rules of the mail sync (ADR-065): which Gmail messages are imported,
 * their flags and direction, participants, attachment states, client links
 * and how long a thread is kept. No I/O, no clock: times come in the input.
 */
import type { AttachmentState, Direction, MatchKind, ParticipantRole } from "./model";
import { MAX_MESSAGE_BYTES } from "./model";

/** Drafts and spam never become platform mail. */
export function shouldImport(labelIds: readonly string[]): boolean {
  return !labelIds.includes("DRAFT") && !labelIds.includes("SPAM");
}

/** Read and trash state as Gmail's labels say (spam counts as trash). */
export function flagsOf(labelIds: readonly string[]): { unread: boolean; trashed: boolean } {
  return {
    unread: labelIds.includes("UNREAD"),
    trashed: labelIds.includes("TRASH") || labelIds.includes("SPAM"),
  };
}

/** Out when Gmail filed it as sent or the mailbox itself sent it. */
export function directionOf(
  labelIds: readonly string[],
  fromAddress: string | null,
  mailboxAddress: string,
): Direction {
  if (labelIds.includes("SENT")) return "out";
  return fromAddress !== null && fromAddress === mailboxAddress.toLowerCase() ? "out" : "in";
}

const ADDRESS = /^[^@\s<>"]+@[^@\s<>"]+\.[^@\s<>"]+$/;
const MAX_PER_ROLE = 100;

export interface PersonIn {
  address?: string | null;
  name?: string | null;
}

export interface Participant {
  role: ParticipantRole;
  position: number;
  address: string;
  name: string | null;
}

/** A lowercased, plausible address (3 to 320 characters), else null. */
export function normalizeAddress(value: string | null | undefined): string | null {
  const a = (value ?? "").trim().toLowerCase();
  return a.length >= 3 && a.length <= 320 && ADDRESS.test(a) ? a : null;
}

/** Control and bidirectional-override characters, which can spoof what a name or subject shows. */
export const UNSAFE_CHARS = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Text safe to store (Postgres refuses NUL) and to show: no NUL, no bidi overrides. */
export function storable(value: string): string {
  return value.replace(/[\u0000\u202a-\u202e\u2066-\u2069]/g, "");
}

function cleanName(value: string | null | undefined): string | null {
  // Control characters out, whitespace collapsed, at most 500 characters.
  const n = (value ?? "").replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim();
  return n === "" ? null : n.slice(0, 500);
}

/**
 * The participants of a message: malformed addresses dropped, duplicates
 * within a role dropped, at most 100 per role, positions from 0.
 */
export function participantsOf(people: Partial<Record<ParticipantRole, readonly PersonIn[]>>) {
  const out: Participant[] = [];
  for (const role of ["from", "to", "cc", "bcc", "reply_to"] as const) {
    const seen = new Set<string>();
    for (const p of people[role] ?? []) {
      const address = normalizeAddress(p.address);
      if (!address || seen.has(address)) continue;
      if (seen.size >= MAX_PER_ROLE) break;
      seen.add(address);
      out.push({ role, position: seen.size - 1, address, name: cleanName(p.name) });
    }
  }
  return out;
}

/** Program and script types a mail attachment may never be opened as. */
const BLOCKED_EXTENSIONS = new Set([
  "exe",
  "com",
  "bat",
  "cmd",
  "scr",
  "pif",
  "msi",
  "msp",
  "cpl",
  "dll",
  "jar",
  "js",
  "jse",
  "vbs",
  "vbe",
  "wsf",
  "wsh",
  "ps1",
  "psm1",
  "hta",
  "lnk",
  "reg",
  "iso",
  "img",
  "vhd",
  "app",
  "dmg",
  "sh",
]);
const BLOCKED_TYPES = new Set([
  "application/x-msdownload",
  "application/x-msdos-program",
  "application/x-dosexec",
  "application/x-sh",
  "application/hta",
  "application/java-archive",
]);

/** remote (fetched on demand), blocked (programs) or too_large. */
export function attachmentState(
  filename: string,
  mimeType: string,
  sizeBytes: number,
): AttachmentState {
  const ext = /\.([a-z0-9]{1,8})$/i.exec(filename.trim())?.[1]?.toLowerCase();
  if ((ext && BLOCKED_EXTENSIONS.has(ext)) || BLOCKED_TYPES.has(mimeType.toLowerCase())) {
    return "blocked";
  }
  return sizeBytes > MAX_MESSAGE_BYTES ? "too_large" : "remote";
}

/** A file name safe to show and to store: no paths, no control characters, 1 to 255 characters. */
export function safeFilename(name: string | null | undefined, fallback: string): string {
  const base = (name ?? "")
    .split(/[\\/]/)
    .pop()!
    .replace(UNSAFE_CHARS, "_")
    .replace(/[<>:"|?*]/g, "_")
    .trim()
    .replace(/^\.+/, "");
  const n = base === "" ? fallback : base;
  if (n.length <= 255) return n;
  const ext = /\.[a-z0-9]{1,8}$/i.exec(n)?.[0] ?? "";
  return n.slice(0, 255 - ext.length) + ext;
}

/** One link of a thread to a register client. */
export interface ClientLink {
  clientId: string;
  match: MatchKind;
}

/**
 * The clients a thread belongs to, from the matches of its participants'
 * addresses (the mailbox's own address left out). An exact match beats a
 * domain match for the same client.
 */
export function clientLinksOf(
  addresses: readonly string[],
  ownAddress: string,
  matches: Readonly<Record<string, readonly ClientLink[]>>,
): ClientLink[] {
  const own = ownAddress.toLowerCase();
  const best = new Map<string, MatchKind>();
  for (const a of addresses) {
    if (a === own) continue;
    for (const m of matches[a] ?? []) {
      if (best.get(m.clientId) !== "exact") best.set(m.clientId, m.match);
    }
  }
  return [...best].map(([clientId, match]) => ({ clientId, match }));
}

const DAY = 86_400_000;
/** Client-linked threads: 3 years after the last message (plan, Max 2026-12-13). */
export const CLIENT_RETENTION_DAYS = 3 * 365;
/** Unlinked threads of a disconnected mailbox. */
export const DISCONNECTED_RETENTION_DAYS = 30;

/**
 * When a thread may be purged (epoch ms), or null while it is kept as a copy
 * of Gmail (a connected mailbox's unlinked mail goes when Gmail drops it).
 */
export function purgeAfter(input: {
  lastMessageAtMs: number;
  clientLinked: boolean;
  workItemLinked: boolean;
  mailboxDisconnectedAtMs: number | null;
}): number | null {
  if (input.workItemLinked) return null;
  if (input.clientLinked) return input.lastMessageAtMs + CLIENT_RETENTION_DAYS * DAY;
  if (input.mailboxDisconnectedAtMs !== null) {
    return input.mailboxDisconnectedAtMs + DISCONNECTED_RETENTION_DAYS * DAY;
  }
  return null;
}

/** Plain text for previews: whitespace collapsed, at most `max` characters. */
export function snippetOf(text: string, max = 200): string {
  const s = text.replace(/\s+/g, " ").trim();
  return s.length <= max ? s : `${s.slice(0, max - 1)}…`;
}

/** Cuts a string to at most `maxBytes` UTF-8 bytes without splitting a character. */
export function capBytes(value: string, maxBytes: number): string {
  if (Buffer.byteLength(value, "utf8") <= maxBytes) return value;
  let out = Buffer.from(value, "utf8").subarray(0, maxBytes).toString("utf8");
  // A cut inside a character decodes to U+FFFD at the end.
  while (out.endsWith("�") || Buffer.byteLength(out, "utf8") > maxBytes) out = out.slice(0, -1);
  return out;
}

/** The RFC 5322 Message-ID without brackets, or null when absent or out of bounds. */
export function messageIdOf(value: string | null | undefined): string | null {
  if (!value) return null;
  const inner = (/<([^<>]*)>/.exec(value)?.[1] ?? value).replace(/[\s"']/g, "");
  return inner.length >= 3 && inner.length <= 998 ? inner : null;
}
