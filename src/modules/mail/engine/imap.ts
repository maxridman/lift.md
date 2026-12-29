/**
 * Pure rules of a mailbox read over IMAP (ADR-112): what makes two copies one
 * message, which conversation it belongs to, and which labels its folders
 * stand for. No I/O, no clock.
 */
import { createHash } from "node:crypto";

import type { FolderRole } from "../ports";
import { messageIdOf, storable } from "./rules";

/** The header block of a message: names lowercased, folded lines joined, the first of repeated ones. */
export function headersOf(block: Buffer): Record<string, string> {
  const text = block.toString("utf8");
  const end = text.search(/\r?\n\r?\n/);
  const lines = (end === -1 ? text : text.slice(0, end)).replace(/\r?\n(?=[ \t])/g, "");
  const out: Record<string, string> = {};
  for (const line of lines.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    out[name] ??= line
      .slice(colon + 1)
      .replace(/\s+/g, " ")
      .trim();
  }
  return out;
}

const hash = (...parts: string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");

/**
 * The key of a message, the same in every folder it is copied or moved to.
 * The Message-ID alone won't do: two different messages can carry the same
 * one. Without it, the time and size of arrival tell messages apart.
 */
export function messageKeyOf(
  headers: Readonly<Record<string, string>>,
  arrived: { internalDate: number; size: number },
): string {
  const id = headers["message-id"] ?? "";
  const rest = [headers["from"] ?? "", headers["date"] ?? "", headers["subject"] ?? ""];
  return id ? hash(id, ...rest) : hash("", ...rest, `${arrived.internalDate}`, `${arrived.size}`);
}

/** Message-IDs a message is said to answer beyond this many are left out. */
const MAX_REFERENCES = 100;

/** The Message-IDs a message answers, the oldest first, without brackets. */
export function answeredIds(headers: Readonly<Record<string, string>>): string[] {
  const list = `${headers["references"] ?? ""} ${headers["in-reply-to"] ?? ""}`;
  const ids = [...list.matchAll(/<[^<>]+>/g)].flatMap((m) => messageIdOf(storable(m[0])) ?? []);
  return [...new Set(ids)].slice(0, MAX_REFERENCES);
}

/** The conversation a message starts or belongs to when none of the messages it answers is held. */
export function conversationKeyOf(
  headers: Readonly<Record<string, string>>,
  messageKey: string,
): string {
  const root = answeredIds(headers)[0] ?? messageIdOf(storable(headers["message-id"] ?? ""));
  return hash("conversation", root ?? messageKey);
}

export function groupBy<T>(list: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of list) {
    const group = out.get(keyOf(item));
    if (group) group.push(item);
    else out.set(keyOf(item), [item]);
  }
  return out;
}

export interface Copy {
  role: FolderRole | null;
  seen: boolean;
}

/**
 * The labels (in Gmail's words, which the module stores) of a message lying in
 * these folders. In the trash only when no copy is anywhere else; unread only
 * when no copy was read. What the mailbox sent is never unread.
 */
export function labelsOf(copies: readonly Copy[]): string[] {
  const has = (role: FolderRole) => copies.some((c) => c.role === role);
  const labels: string[] = [];
  if (has("inbox")) labels.push("INBOX");
  if (has("sent")) labels.push("SENT");
  if (copies.length > 0 && copies.every((c) => c.role === "trash")) labels.push("TRASH");
  if (copies.length > 0 && !has("sent") && copies.every((c) => !c.seen)) labels.push("UNREAD");
  return labels;
}
