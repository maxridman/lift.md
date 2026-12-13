/**
 * Public interface of the mail module (docs/ARCHITECTURE.md section 4.2,
 * ADR-065): Gmail inboxes, personal (owner-only) and shared (members only),
 * client matching, replies and signatures. Built in phases (M9 plan).
 */
export {
  type AuthUrlParams,
  type ClientAddressBook,
  type ClientAddressMatch,
  gatewayErrorCode,
  type GmailLabel,
  type GrantedTokens,
  type HistoryChange,
  type HistoryPage,
  type MailboxClient,
  type MailboxGateway,
  type MailboxProfile,
  type MailGatewayErrorCode,
  type MessageListPage,
  type MessageMeta,
  type MessageRef,
  type RawMessage,
  type SentMessage,
  type StaffDirectory,
} from "./ports";
export {
  BACKFILL_DAYS,
  MAILBOX_KINDS,
  MAILBOX_STATUSES,
  type MailboxKind,
  type MailboxStatus,
  MAX_MESSAGE_BYTES,
} from "./engine/model";
export {
  CONNECT_SUBSCRIBER,
  MAILBOX_AUTHORIZED,
  MAILBOX_CONNECTED,
  MAILBOX_DISCONNECTED,
  REVOKE_SUBSCRIBER,
} from "./service/events";
export {
  addInboxMember,
  CALLBACK_PATH,
  completeConnect,
  type ConnectDeps,
  disconnectMailbox,
  listMyMailboxes,
  listSharedInboxes,
  type MailboxView,
  removeInboxMember,
  runConnect,
  runRevoke,
  setMailboxPaused,
  type SharedInboxView,
  startConnect,
  sweepExpiredOauthCodes,
  type WorkerDeps,
} from "./service/mailboxes";
export { listMailboxesToSync, runSync, type SyncDeps, type SyncOutcome } from "./service/sync";
