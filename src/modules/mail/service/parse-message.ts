/**
 * Turns a raw RFC 822 message from Gmail into the rows the mail module stores
 * (ADR-065), with `postal-mime` (no network, no files). Bodies are capped at
 * 1 MB each, HTML is sanitized, and attachments are described, not stored:
 * their bytes stay in Gmail until someone opens or saves one.
 */
import PostalMime, { type Address } from "postal-mime";

import type { AttachmentState, Direction } from "../engine/model";
import {
  attachmentState,
  capBytes,
  directionOf,
  flagsOf,
  messageIdOf,
  participantsOf,
  type Participant,
  type PersonIn,
  safeFilename,
  snippetOf,
  storable,
  UNSAFE_CHARS,
} from "../engine/rules";
import { htmlToText, sanitizeEmailHtml } from "./html";

const BODY_CAP = 1024 * 1024;
/** HTML beyond this is not sanitized (a message's text is never that long). */
const HTML_INPUT_CAP = 4 * 1024 * 1024;
/** Attachments listed per message; the rest are left in Gmail. */
export const MAX_ATTACHMENTS = 200;

export interface ParsedAttachment {
  /** The part's position among the message's attachments (fetching finds it again by this). */
  part: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentId: string | null;
  state: AttachmentState;
}

export interface ParsedMessage {
  rfcMessageId: string | null;
  subject: string;
  sentAt: Date;
  direction: Direction;
  fromName: string | null;
  bodyText: string;
  bodyHtml: string | null;
  snippet: string;
  unread: boolean;
  trashed: boolean;
  participants: Participant[];
  attachments: ParsedAttachment[];
}

export interface ParseInput {
  raw: Buffer;
  labelIds: readonly string[];
  /** Gmail's receive time, used when the Date header is missing or nonsense. */
  internalDate: number;
  mailboxAddress: string;
}

function people(list: readonly Address[] | undefined): PersonIn[] {
  const out: PersonIn[] = [];
  for (const a of list ?? []) {
    if (a.group) out.push(...a.group.map((m) => ({ address: m.address, name: m.name })));
    else out.push({ address: a.address, name: a.name });
  }
  return out;
}

function sizeOf(content: ArrayBuffer | Uint8Array | string): number {
  return typeof content === "string" ? Buffer.byteLength(content) : content.byteLength;
}

function cleanSubject(value: string | undefined): string {
  return (value ?? "").replace(UNSAFE_CHARS, " ").replace(/\s+/g, " ").trim().slice(0, 1000);
}

export async function parseMessage(input: ParseInput): Promise<ParsedMessage> {
  const email = await PostalMime.parse(input.raw, {
    attachmentEncoding: "arraybuffer",
    maxNestingDepth: 50,
  });

  const participants = participantsOf({
    from: people(email.from ? [email.from] : []),
    to: people(email.to),
    cc: people(email.cc),
    bcc: people(email.bcc),
    reply_to: people(email.replyTo),
  });
  const from = participants.find((p) => p.role === "from") ?? null;

  const dated = email.date ? Date.parse(email.date) : Number.NaN;
  // A Date header more than a day after Gmail received the message is not believed.
  const sentAt = new Date(
    Number.isFinite(dated) && dated <= input.internalDate + 86_400_000 ? dated : input.internalDate,
  );

  const html = email.html ? storable(email.html.slice(0, HTML_INPUT_CAP)) : null;
  const bodyHtml = html ? fitHtml(sanitizeEmailHtml(html)) : null;
  const text = email.text?.trim() ? email.text : html ? htmlToText(html) : "";
  const bodyText = capBytes(storable(text), BODY_CAP);

  const attachments = email.attachments.slice(0, MAX_ATTACHMENTS).map((a, i): ParsedAttachment => {
    const filename = safeFilename(a.filename, `attachment-${i + 1}`);
    const mimeType = storable(a.mimeType || "application/octet-stream")
      .toLowerCase()
      .slice(0, 255);
    const sizeBytes = sizeOf(a.content);
    return {
      part: i,
      filename,
      mimeType,
      sizeBytes,
      contentId: a.contentId
        ? storable(a.contentId.replace(/^<|>$/g, "")).slice(0, 998) || null
        : null,
      state: attachmentState(filename, mimeType, sizeBytes),
    };
  });

  return {
    rfcMessageId: messageIdOf(storable(email.messageId ?? "")),
    subject: cleanSubject(email.subject),
    sentAt,
    direction: directionOf(input.labelIds, from?.address ?? null, input.mailboxAddress),
    fromName: from?.name ?? null,
    bodyText,
    bodyHtml,
    snippet: snippetOf(bodyText).slice(0, 1000),
    ...flagsOf(input.labelIds),
    participants,
    attachments,
  };
}

/** Sanitized HTML within 1 MB, cut at a tag boundary and cleaned again so no tag is left open. */
function fitHtml(html: string): string {
  if (Buffer.byteLength(html, "utf8") <= BODY_CAP) return html;
  const cut = capBytes(html, BODY_CAP);
  const end = cut.lastIndexOf(">");
  return capBytes(sanitizeEmailHtml(end > 0 ? cut.slice(0, end + 1) : ""), BODY_CAP);
}

/** The bytes of some attachments, found again by their positions (`ParsedAttachment.part`). */
export async function attachmentParts(
  raw: Buffer,
  parts: readonly number[],
): Promise<Map<number, Buffer>> {
  const email = await PostalMime.parse(raw, {
    attachmentEncoding: "arraybuffer",
    maxNestingDepth: 50,
  });
  const out = new Map<number, Buffer>();
  for (const part of new Set(parts)) {
    const content = email.attachments[part]?.content;
    if (content === undefined) continue;
    out.set(
      part,
      typeof content === "string" ? Buffer.from(content) : Buffer.from(new Uint8Array(content)),
    );
  }
  return out;
}

/** The position in a stored `gmail_attachment_id` ("part:3"), or null. */
export function partOf(gmailAttachmentId: string | null): number | null {
  const n = /^part:(\d{1,4})$/.exec(gmailAttachmentId ?? "")?.[1];
  return n === undefined ? null : Number(n);
}
