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
