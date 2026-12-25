/**
 * Ports of the mail module (docs/ARCHITECTURE.md section 4.3, ADR-065). The
 * Gmail adapter (src/integrations/gmail) and its fake serve `MailboxGateway`
 * structurally; the composition root wires them and the register's
 * `ClientAddressBook` in.
 */
import type { ActorContext } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

/** What Google returned for an authorization code (ADR-065). */
export interface GrantedTokens {
  refreshToken: string;
  /** The Google account's address, from the ID token Google sent over TLS. */
  email: string;
  /** Granted scopes, space separated. */
  scope: string;
}

export interface AuthUrlParams {
  state: string;
  codeChallenge: string;
  redirectUri: string;
  loginHint?: string;
}

export interface MailboxProfile {
  email: string;
  historyId: string;
}

export type HistoryChange =
  | { kind: "added"; messageId: string; threadId: string }
  | { kind: "deleted"; messageId: string; threadId: string }
  | { kind: "labels"; messageId: string; threadId: string; labelIds: string[] };

export interface HistoryPage {
  changes: HistoryChange[];
  historyId: string;
  nextPageToken: string | null;
}

export interface MessageRef {
  id: string;
  threadId: string;
}

export interface MessageListPage {
  messages: MessageRef[];
  nextPageToken: string | null;
}

/** A message's headers and labels, without the body (format=metadata). */
export interface MessageMeta {
  id: string;
  threadId: string;
  labelIds: string[];
  internalDate: number;
  sizeEstimate: number;
  headers: Record<string, string>;
}

export interface RawMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  internalDate: number;
  raw: Buffer;
}

export interface GmailLabel {
  id: string;
  name: string;
  type: "system" | "user";
}

export interface SentMessage {
  id: string;
  threadId: string;
}

/** One mailbox, reached with its refresh token. */
export interface MailboxClient {
  profile(): Promise<MailboxProfile>;
  /** Changes since `startHistoryId`; throws `GmailError` code `cursor_expired` when Google no longer has it. */
  listHistory(startHistoryId: string, pageToken?: string): Promise<HistoryPage>;
  /** Message ids matching a Gmail search (backfill: `newer_than:90d`), newest first. */
  listMessages(query: string, pageToken?: string): Promise<MessageListPage>;
  getMeta(messageId: string): Promise<MessageMeta>;
  getRaw(messageId: string): Promise<RawMessage>;
  getAttachment(messageId: string, attachmentId: string): Promise<Buffer>;
  listLabels(): Promise<GmailLabel[]>;
  /** Adds and removes labels (read = remove UNREAD, archive = remove INBOX, trash = add TRASH). */
  modify(
    messageIds: readonly string[],
    add: readonly string[],
    remove: readonly string[],
  ): Promise<void>;
  /** The Gmail id of a message with this RFC 822 Message-ID, if the mailbox has one. */
  findByMessageId(rfcMessageId: string): Promise<string | null>;
  send(raw: Buffer, threadId?: string): Promise<SentMessage>;
}

export interface MailboxGateway {
  /** The Google consent URL; pure, no network. */
  authUrl(params: AuthUrlParams): string;
  exchangeCode(code: string, codeVerifier: string, redirectUri: string): Promise<GrantedTokens>;
  forMailbox(refreshToken: string): MailboxClient;
  /** Revokes a refresh token at Google; an already invalid token counts as revoked. */
  revoke(refreshToken: string): Promise<void>;
}

export type MailGatewayErrorCode =
  | "invalid_grant"
  | "cursor_expired"
  | "not_found"
  | "rate_limited"
  | "unavailable"
  | "bad_response"
  | "refused";

const GATEWAY_CODES: ReadonlySet<string> = new Set<MailGatewayErrorCode>([
  "invalid_grant",
  "cursor_expired",
  "not_found",
  "rate_limited",
  "unavailable",
  "bad_response",
  "refused",
]);

/**
 * The stable code of a gateway failure (the adapter throws `GmailError` with
 * `code`), or null for anything else. Structural, so the module never imports
 * the adapter.
 */
export function gatewayErrorCode(error: unknown): MailGatewayErrorCode | null {
  if (!(error instanceof Error) || error.name !== "GmailError") return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && GATEWAY_CODES.has(code)
    ? (code as MailGatewayErrorCode)
    : null;
}

/** A register client an address or domain points to (exact contact email or domain). */
export interface ClientAddressMatch {
  clientId: string;
  match: "exact" | "domain";
}

/**
 * Reads client and contact addresses from the register for matching mail to
 * clients (mail may not read register tables). Runs under the given actor:
 * the register checks `register.read`; the sync job uses a system actor, and
 * what a user then sees is decided by mail's own rules.
 */
export interface ClientAddressBook {
  /** Matches per lowercased address; addresses without one are left out. */
  match(
    db: DbExecutor,
    ctx: ActorContext,
    addresses: readonly string[],
    publicDomains: ReadonlySet<string>,
  ): Promise<Record<string, ClientAddressMatch[]>>;
}

/** The signed-in user's own sign-in email (identity), for personal mailboxes. */
export interface StaffDirectory {
  ownEmail(db: DbExecutor, ctx: ActorContext): Promise<string | null>;
}

/** A person as their signature shows them. */
export interface MailContact {
  name: string;
  email: string;
  phone: string | null;
}

/** Names and phones for signatures and the From line (identity). */
export interface StaffContacts {
  own(db: DbExecutor, ctx: ActorContext): Promise<MailContact | null>;
  /** Everyone who may connect a mailbox; needs `mail.signature.manage`. */
  all(db: DbExecutor, ctx: ActorContext): Promise<MailContact[]>;
}
