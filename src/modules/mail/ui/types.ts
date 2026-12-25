import type { ActionResult } from "@/platform/action";

import type { MailboxKind, MailboxStatus, OutgoingKind } from "../engine/model";

/** A mailbox as the screens get it (serializable). */
export interface MailboxItem {
  id: string;
  kind: MailboxKind;
  address: string;
  displayName: string | null;
  status: MailboxStatus;
  errorCode: string | null;
  lastSyncAt: string | null;
  version: number;
}

export interface SharedInboxItem extends MailboxItem {
  memberIds: string[];
}

export type MailMode = "off" | "gmail" | "fake";

/** Error codes a mailbox can show; anything else reads as "unknown". */
export const MAILBOX_ERRORS = [
  "address_mismatch",
  "consent_denied",
  "code_expired",
  "invalid_grant",
  "refused",
  "unavailable",
  "rate_limited",
  "bad_response",
  "not_found",
] as const;

export type MailboxError = (typeof MAILBOX_ERRORS)[number];

export function isMailboxError(code: string): code is MailboxError {
  return (MAILBOX_ERRORS as readonly string[]).includes(code);
}

export const FOLDER_TABS = ["inbox", "sent", "archive", "trash"] as const;
export type FolderTab = (typeof FOLDER_TABS)[number];

/** A mailbox in the inbox picker (serializable). */
export interface InboxMailboxItem {
  id: string;
  kind: MailboxKind;
  address: string;
  displayName: string | null;
  status: string;
  unread: number;
  /** May this user write from it and change its mail? */
  canWork: boolean;
}

/** A thread row (dates as ISO strings). */
export interface ThreadItem {
  id: string;
  subject: string;
  lastMessageAt: string;
  status: string | null;
  unread: number;
  messages: number;
  snippet: string;
  fromName: string | null;
  fromAddress: string | null;
  clients: { id: string; name: string }[];
  domainOnly: boolean;
  hasAttachments: boolean;
}

export interface AttachmentItem {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  /** A picture shown inside the text. */
  inline: boolean;
  contentId: string | null;
  state: string;
}

/** What an attachment can do now (service/attachments.ts). */
export type AttachmentState = "ready" | "pending" | "remote" | "blocked" | "too_large";

/** Server actions for the attachments of a message. */
export interface AttachmentActions {
  request(input: {
    attachmentIds: string[];
  }): Promise<ActionResult<Record<string, AttachmentState>>>;
  statuses(input: {
    attachmentIds: string[];
  }): Promise<ActionResult<Record<string, AttachmentState>>>;
  save(input: { attachmentId: string; folderId: string | null }): Promise<ActionResult<null>>;
}

/** Where "Save to Files" can put a file. `folderId` null is My Files. */
export interface SaveTarget {
  folderId: string | null;
  name: string;
}

/** A message on its way, not sent, or sent moments ago (dates as ISO strings). */
export interface OutgoingEntry {
  id: string;
  to: string[];
  subject: string;
  snippet: string;
  files: number;
  status: "queued" | "sent" | "failed";
  errorCode: string | null;
  requestedAt: string;
}

/** What the compose form needs to know about the address it writes from. */
export interface ComposeSender {
  mailboxId: string;
  address: string;
  label: string;
  /** Shown under the text; it always goes along. */
  signatureHtml: string | null;
}

/** What the compose form opens with. */
export interface ComposeDraft {
  kind: OutgoingKind;
  sourceMessageId: string | null;
  to: string[];
  cc: string[];
  subject: string;
  /** Files of the forwarded message, all chosen at first. */
  forward: { id: string; filename: string; sizeBytes: number }[];
}

export interface MessageItem {
  id: string;
  direction: "in" | "out";
  sentAt: string;
  fromName: string | null;
  bodyText: string;
  bodyHtml: string | null;
  unread: boolean;
  trashed: boolean;
  inInbox: boolean;
  participants: { role: string; address: string; name: string | null }[];
  attachments: AttachmentItem[];
}

export interface ThreadDetail {
  id: string;
  subject: string;
  mailbox: { id: string; kind: MailboxKind; label: string; address: string; active: boolean };
  clients: { id: string; name: string; match: "exact" | "domain" }[];
  canWork: boolean;
  messages: MessageItem[];
}
