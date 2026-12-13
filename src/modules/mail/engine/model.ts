/**
 * Value sets of the mail module (ADR-065). Shared by the Drizzle schema's
 * checks, the services' Zod schemas and the screens.
 */
export const MAILBOX_KINDS = ["personal", "shared"] as const;
export type MailboxKind = (typeof MAILBOX_KINDS)[number];

/** connecting → active ⇄ paused; error when Google refuses; disconnected is final. */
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

export const MATCH_KINDS = ["exact", "domain"] as const;
export type MatchKind = (typeof MATCH_KINDS)[number];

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

export const OUTGOING_STATUSES = ["queued", "sent", "failed"] as const;
export type OutgoingStatus = (typeof OUTGOING_STATUSES)[number];

/** Days of history a newly connected mailbox imports (Max, 2026-12-13). */
export const BACKFILL_DAYS = 90;
/** Gmail's own limit for one message, attachments included. */
export const MAX_MESSAGE_BYTES = 25 * 1024 * 1024;
/** How long a sealed authorization code waits for the worker. */
export const OAUTH_CODE_TTL_MS = 10 * 60 * 1000;
