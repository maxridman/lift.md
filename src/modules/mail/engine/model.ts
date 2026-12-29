/**
 * Value sets of the mail module (ADR-065). Shared by the Drizzle schema's
 * checks, the services' Zod schemas and the screens.
 */
export const MAILBOX_KINDS = ["personal", "shared"] as const;
export type MailboxKind = (typeof MAILBOX_KINDS)[number];

/** Where a mailbox lives: Gmail's API, or Zoho over IMAP and SMTP (ADR-112). Set once. */
export const MAIL_PROVIDERS = ["gmail", "zoho"] as const;
export type MailProvider = (typeof MAIL_PROVIDERS)[number];

/** connecting → active ⇄ paused; error when the provider refuses; disconnected is final. */
export const MAILBOX_STATUSES = [
  "connecting",
  "active",
  "paused",
  "error",
  "disconnected",
] as const;
export type MailboxStatus = (typeof MAILBOX_STATUSES)[number];

export const THREAD_STATUSES = ["open", "assigned", "done"] as const;
export type ThreadStatus = (typeof THREAD_STATUSES)[number];

/** exact address, shared domain (to check), or linked by a person. */
export const MATCH_KINDS = ["exact", "domain", "manual", "removed"] as const;
export type MatchKind = (typeof MATCH_KINDS)[number];
/** A link people see. `removed` only remembers that someone took the client off, so the next message doesn't add it again. */
export type LinkKind = Exclude<MatchKind, "removed">;

export const DIRECTIONS = ["in", "out"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const PARTICIPANT_ROLES = ["from", "to", "cc", "bcc", "reply_to"] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];

/** remote: still only in Gmail; stored: in object storage; the rest are refusals. */
export const ATTACHMENT_STATES = [
  "remote",
  "stored",
  "too_large",
  "blocked",
  "pending_scan",
] as const;
export type AttachmentState = (typeof ATTACHMENT_STATES)[number];

export const LINK_ENTITY_TYPES = ["idle_period", "purchase_request", "project_task"] as const;
export type LinkEntityType = (typeof LINK_ENTITY_TYPES)[number];

/** queued → sent or failed; failed → queued (retry) or discarded. Sent and discarded are final. */
export const OUTGOING_STATUSES = ["queued", "sent", "failed", "discarded"] as const;
export type OutgoingStatus = (typeof OUTGOING_STATUSES)[number];

export const OUTGOING_KINDS = ["new", "reply", "reply_all", "forward"] as const;
export type OutgoingKind = (typeof OUTGOING_KINDS)[number];

/** Recipients of one message, To, Cc and Bcc together. */
export const MAX_RECIPIENTS = 50;
/** Files on one outgoing message, new and forwarded together. */
export const MAX_OUTGOING_FILES = 20;
/** Their total size: base64 makes them a third larger, and Gmail takes 25 MB. */
export const MAX_OUTGOING_BYTES = 18 * 1024 * 1024;
/** Longest text a person can write in one message. */
export const MAX_BODY_CHARS = 60_000;
/** Longest signature, as text or HTML. */
export const MAX_SIGNATURE_BYTES = 32_768;

/** Days of history a newly connected mailbox imports (Max, 2026-12-13). */
export const BACKFILL_DAYS = 90;
/** Gmail's own limit for one message, attachments included. */
export const MAX_MESSAGE_BYTES = 25 * 1024 * 1024;
/** How long a sealed authorization code waits for the worker. */
export const OAUTH_CODE_TTL_MS = 10 * 60 * 1000;
