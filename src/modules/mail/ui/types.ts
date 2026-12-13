import type { MailboxKind, MailboxStatus } from "../engine/model";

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
  attachments: {
    id: string;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    inline: boolean;
    state: string;
  }[];
}

export interface ThreadDetail {
  id: string;
  subject: string;
  mailbox: { id: string; kind: MailboxKind; label: string };
  clients: { id: string; name: string; match: "exact" | "domain" }[];
  canWork: boolean;
  messages: MessageItem[];
}
