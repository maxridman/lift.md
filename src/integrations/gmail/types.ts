/**
 * The shapes the Gmail adapter serves. They match the mail module's
 * `MailboxGateway` port structurally, so this folder doesn't import the
 * module (boundaries); the composition root checks the match at compile time.
 */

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

export type GmailErrorCode =
  | "invalid_grant"
  | "cursor_expired"
  | "not_found"
  | "rate_limited"
  | "unavailable"
  | "bad_response"
  | "refused";

/** A failure with a stable code; the message never holds a token or mail content. */
export class GmailError extends Error {
  override name = "GmailError";
  constructor(
    readonly code: GmailErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}
