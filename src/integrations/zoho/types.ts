/**
 * The shapes the Zoho adapter serves (ADR-112). They match the mail module's
 * `ImapGateway` port structurally, so this folder doesn't import the module;
 * the composition root checks the match at compile time.
 */
export type FolderRole = "inbox" | "sent" | "archive" | "trash";

export interface ImapFolder {
  path: string;
  /** null for the user's own folders. Drafts and spam are never listed. */
  role: FolderRole | null;
  /** Changes with the folder's messages and their read marks; null when the server doesn't say. */
  state: string | null;
}

export interface ImapEntry {
  uid: number;
  seen: boolean;
  /** When the server received it (epoch ms); kept when a message is moved. */
  internalDate: number;
  size: number;
}

export interface ImapListing {
  uidValidity: string;
  messages: ImapEntry[];
}

export interface ImapAccount {
  address: string;
  /** An app-specific password made in Zoho for the platform. */
  password: string;
}

export interface Envelope {
  from: string;
  /** Everyone who gets it, Bcc included. */
  to: readonly string[];
}

/** One connection to a mailbox, opened on first use. Always `close` it. */
export interface ImapSession {
  /** Signs in for reading and for sending; throws when either is refused. */
  verify(): Promise<void>;
  folders(): Promise<ImapFolder[]>;
  /** The messages of a folder received since a day. */
  list(path: string, since: Date): Promise<ImapListing>;
  /** Header blocks by UID; messages gone meanwhile are left out. */
  headers(path: string, uidValidity: string, uids: readonly number[]): Promise<Map<number, Buffer>>;
  /** A whole message, not marked as read; null when it isn't there (any more). */
  raw(path: string, uidValidity: string, uid: number): Promise<Buffer | null>;
  setSeen(path: string, uidValidity: string, uids: readonly number[], seen: boolean): Promise<void>;
  /** Moves messages; answers the new UIDs when the server tells them. */
  move(
    path: string,
    uidValidity: string,
    uids: readonly number[],
    to: string,
  ): Promise<{ uidValidity: string; uids: Map<number, number> } | null>;
  /** The folder with this role, made when the mailbox has none. */
  ensureFolder(role: FolderRole): Promise<string>;
  /** UIDs of a folder whose header holds this value. */
  findByHeader(path: string, header: string, value: string): Promise<ImapListing>;
  /** Sends a finished message; answers the recipients the server refused. */
  send(raw: Buffer, envelope: Envelope): Promise<{ refused: string[] }>;
  close(): Promise<void>;
}

export interface ImapGateway {
  open(account: ImapAccount): ImapSession;
}

export type MailProviderErrorCode =
  | "invalid_grant"
  | "imap_off"
  | "not_found"
  | "rate_limited"
  | "unavailable"
  | "bad_response"
  | "refused"
  /** The message was handed over, but the server's answer was lost. */
  | "unconfirmed";

/** A failure of the mail server or the way to it. Its message never holds an address or a password. */
export class MailProviderError extends Error {
  override readonly name = "MailProviderError";
  constructor(
    readonly code: MailProviderErrorCode,
    message: string,
  ) {
    super(message);
  }
}
