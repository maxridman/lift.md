import type { ActionResult } from "@/platform/action";

import type {
  LinkEntityType,
  LinkKind,
  MailboxKind,
  MailboxStatus,
  MailProvider,
  OutgoingKind,
  ThreadStatus,
} from "../engine/model";

/** A mailbox as the screens get it (serializable). */
export interface MailboxItem {
  id: string;
  kind: MailboxKind;
  provider: MailProvider;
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

/** Whether mail works here, and where a mailbox can be connected. */
export interface MailSetup {
  mode: "off" | "live" | "fake";
  providers: readonly MailProvider[];
}

/** Error codes a mailbox can show, for each provider; anything else reads as "unknown". */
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
export const ZOHO_ERRORS = [
  "invalid_grant",
  "imap_off",
  "code_expired",
  "unavailable",
  "rate_limited",
  "refused",
  "bad_response",
] as const;

/** The text key (under mail.accounts) for what is wrong with a mailbox. */
export function mailboxErrorKey(provider: MailProvider, code: string) {
  if (provider === "zoho") {
    return `zohoErrors.${ZOHO_ERRORS.find((e) => e === code) ?? "unknown"}` as const;
  }
  return `errors.${MAILBOX_ERRORS.find((e) => e === code) ?? "unknown"}` as const;
}

/** The folders in the rail: a personal mailbox as in Gmail, a shared inbox as a queue. The first opens. */
export const FOLDER_TABS = {
  personal: ["inbox", "sent", "archive", "trash"],
  shared: ["open", "assigned", "done", "sent", "trash"],
} as const satisfies Record<MailboxKind, readonly string[]>;
export type FolderTab = (typeof FOLDER_TABS)[MailboxKind][number];

/** The folder asked for, or the mailbox's first when it has no such folder. */
export function folderOf(kind: MailboxKind, asked: string | undefined): FolderTab {
  const tabs: readonly FolderTab[] = FOLDER_TABS[kind];
  return tabs.find((f) => f === asked) ?? tabs[0]!;
}

/** A mailbox in the inbox picker (serializable). */
export interface InboxMailboxItem {
  id: string;
  kind: MailboxKind;
  address: string;
  displayName: string | null;
  status: string;
  unread: number;
  /** Shared inboxes: conversations nobody has taken yet. */
  open: number;
  /** May this user write from it and change its mail? */
  canWork: boolean;
}

/** A thread row (dates as ISO strings). */
export interface ThreadItem {
  id: string;
  subject: string;
  lastMessageAt: string;
  status: ThreadStatus | null;
  /** Who has it, in a shared inbox. */
  assignee: string | null;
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
  /** Recipients the mail server refused although the others got it. */
  refused: string[];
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

/** A shared inbox conversation's place in the queue. */
export interface ThreadQueue {
  status: ThreadStatus;
  version: number;
  assignee: { value: string; label: string } | null;
  /** The people it can be given to. */
  members: { value: string; label: string }[];
}

export interface ThreadDetail {
  id: string;
  subject: string;
  mailbox: { id: string; kind: MailboxKind; label: string; address: string; active: boolean };
  clients: { id: string; name: string; match: LinkKind }[];
  canWork: boolean;
  /** Null in a personal mailbox. */
  queue: ThreadQueue | null;
  /** What was made from it; `label` null when the reader may not open it. */
  links: { type: LinkEntityType; id: string; label: string | null; href: string | null }[];
  messages: MessageItem[];
}
