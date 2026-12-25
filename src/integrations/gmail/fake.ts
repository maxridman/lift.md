/**
 * In-memory Gmail for tests and the local demo (ADR-065). It keeps
 * mailboxes, labels and a history log like the real service, so the sync,
 * the two-way label changes and the reply retry check run against it.
 * `authUrl` sends the browser straight back to the callback with a code
 * `fake:<address>`, so connecting works locally without Google.
 */
import { randomUUID } from "node:crypto";

import {
  GmailError,
  type GmailLabel,
  type HistoryChange,
  type MailboxClient,
  type MailboxGateway,
  type MessageMeta,
} from "./types";

interface FakeMessage {
  id: string;
  threadId: string;
  labelIds: Set<string>;
  internalDate: number;
  raw: Buffer;
  attachments: Map<string, Buffer>;
}

interface FakeMailbox {
  email: string;
  messages: Map<string, FakeMessage>;
  labels: GmailLabel[];
  history: Array<{ id: number; change: HistoryChange }>;
  historyId: number;
  /** History before this id is gone (cursor expired). */
  oldestHistory: number;
}

const SYSTEM_LABELS = ["INBOX", "SENT", "UNREAD", "TRASH", "SPAM", "STARRED", "IMPORTANT", "DRAFT"];

/** Header block of a raw message, unfolded, keys lowercased; the first of repeated headers wins, as in the Gmail adapter. */
export function rawHeaders(raw: Buffer): Record<string, string> {
  const text = raw.toString("utf8");
  const end = text.search(/\r?\n\r?\n/);
  const block = (end === -1 ? text : text.slice(0, end)).replace(/\r?\n[ \t]+/g, " ");
  const headers: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const key = line.slice(0, i).trim().toLowerCase();
    const value = line.slice(i + 1).trim();
    headers[key] ??= value;
  }
  return headers;
}

export interface DeliverOptions {
  raw: Buffer | string;
  threadId?: string;
  labelIds?: string[];
  internalDate?: number;
  attachments?: Record<string, Buffer>;
}

export interface FakeGmail extends MailboxGateway {
  readonly mode: "fake";
  /** Creates (or returns) a mailbox; its refresh token is `rt:<address>`. */
  addMailbox(email: string): void;
  /** Puts a message into a mailbox and logs it in its history; returns its id. */
  deliver(email: string, options: DeliverOptions): { id: string; threadId: string };
  /** Changes labels as if done in Gmail (logged in history). */
  relabel(email: string, messageId: string, add: string[], remove: string[]): void;
  /** Drops the history so the next `listHistory` reports `cursor_expired`. */
  expireHistory(email: string): void;
  labelsOf(email: string, messageId: string): string[];
  /** Raw messages sent through `send`, in order. */
  readonly sent: Array<{ email: string; raw: Buffer; threadId?: string; id: string }>;
  readonly revoked: string[];
  /** Makes the next N calls of a mailbox fail with this code. */
  failNext(email: string, code: GmailError["code"], times?: number): void;
  /**
   * The next send goes out, but its answer is lost (a timeout). With
   * `newMessageId` Gmail also replaced our Message-ID with its own.
   */
  loseNextSendAnswer(email: string, options?: { newMessageId?: boolean }): void;
}

export function createFakeGmail(): FakeGmail {
  const boxes = new Map<string, FakeMailbox>();
  const revokedTokens = new Set<string>();
  const failures = new Map<string, { code: GmailError["code"]; times: number }>();
  const sent: FakeGmail["sent"] = [];
  const revoked: string[] = [];
  const lost = new Map<string, { newMessageId: boolean }>();
  let clock = Date.UTC(2026, 11, 1);

  function box(email: string): FakeMailbox {
    const b = boxes.get(email.toLowerCase());
    if (!b) throw new GmailError("not_found", "no such mailbox");
    return b;
  }

  function log(b: FakeMailbox, change: HistoryChange) {
    b.historyId += 1;
    b.history.push({ id: b.historyId, change });
  }

  function checkFailure(email: string) {
    const f = failures.get(email);
    if (f && f.times > 0) {
      f.times -= 1;
      throw new GmailError(f.code, `scripted ${f.code}`);
    }
  }

  function setLabels(
    b: FakeMailbox,
    m: FakeMessage,
    add: readonly string[],
    remove: readonly string[],
  ) {
    for (const l of add) m.labelIds.add(l);
    for (const l of remove) m.labelIds.delete(l);
    log(b, { kind: "labels", messageId: m.id, threadId: m.threadId, labelIds: [...m.labelIds] });
  }

  function emailOfToken(refreshToken: string): string {
    if (revokedTokens.has(refreshToken) || !refreshToken.startsWith("rt:")) {
      throw new GmailError("invalid_grant", "Google refused the grant");
    }
    return refreshToken.slice(3);
  }

  const fake: FakeGmail = {
    mode: "fake",
    sent,
    revoked,

    addMailbox(email) {
      const key = email.toLowerCase();
      if (boxes.has(key)) return;
      boxes.set(key, {
        email: key,
        messages: new Map(),
        labels: SYSTEM_LABELS.map((id) => ({ id, name: id, type: "system" as const })),
        history: [],
        historyId: 1000,
        oldestHistory: 0,
      });
    },

    deliver(email, options) {
      const b = box(email);
      const id = randomUUID().replaceAll("-", "").slice(0, 16);
      const threadId = options.threadId ?? id;
      clock += 60_000;
      b.messages.set(id, {
        id,
        threadId,
        labelIds: new Set(options.labelIds ?? ["INBOX", "UNREAD"]),
        internalDate: options.internalDate ?? clock,
        raw: Buffer.isBuffer(options.raw) ? options.raw : Buffer.from(options.raw),
        attachments: new Map(Object.entries(options.attachments ?? {})),
      });
      log(b, { kind: "added", messageId: id, threadId });
      return { id, threadId };
    },

    relabel(email, messageId, add, remove) {
      const b = box(email);
      const m = b.messages.get(messageId);
      if (!m) throw new GmailError("not_found", "no such message");
      setLabels(b, m, add, remove);
    },

    expireHistory(email) {
      const b = box(email);
      b.oldestHistory = b.historyId + 1;
    },

    labelsOf(email, messageId) {
      return [...(box(email).messages.get(messageId)?.labelIds ?? [])].sort();
    },

    failNext(email, code, times = 1) {
      failures.set(email.toLowerCase(), { code, times });
    },

    loseNextSendAnswer(email, options) {
      lost.set(email.toLowerCase(), { newMessageId: options?.newMessageId ?? false });
    },

    authUrl(params) {
      const url = new URL(params.redirectUri);
      url.searchParams.set("code", `fake:${params.loginHint ?? "demo@lift.md"}`);
      url.searchParams.set("state", params.state);
      return url.toString();
    },

    async exchangeCode(code) {
      if (!code.startsWith("fake:")) throw new GmailError("invalid_grant", "unknown code");
      const email = code.slice(5).toLowerCase();
      fake.addMailbox(email);
      return {
        refreshToken: `rt:${email}`,
        email,
        scope: "openid email https://www.googleapis.com/auth/gmail.modify",
      };
    },

    async revoke(refreshToken) {
      revokedTokens.add(refreshToken);
      revoked.push(refreshToken);
    },

    forMailbox(refreshToken): MailboxClient {
      const mailbox = () => {
        const email = emailOfToken(refreshToken);
        checkFailure(email);
        return box(email);
      };
      const message = (b: FakeMailbox, id: string) => {
        const m = b.messages.get(id);
        if (!m) throw new GmailError("not_found", "no such message");
        return m;
      };
      return {
        async profile() {
          const b = mailbox();
          return { email: b.email, historyId: String(b.historyId) };
        },
        async listHistory(startHistoryId, pageToken) {
          const b = mailbox();
          const start = Number(startHistoryId);
          if (start < b.oldestHistory) {
            throw new GmailError("cursor_expired", "history cursor expired", 404);
          }
          const all = b.history.filter((h) => h.id > start);
          const offset = pageToken ? Number(pageToken) : 0;
          const page = all.slice(offset, offset + 50);
          const more = offset + 50 < all.length;
          return {
            changes: page.map((h) => h.change),
            historyId: String(b.historyId),
            nextPageToken: more ? String(offset + 50) : null,
          };
        },
        async listMessages(_query, pageToken) {
          const b = mailbox();
          const all = [...b.messages.values()]
            .filter((m) => !m.labelIds.has("TRASH") && !m.labelIds.has("SPAM"))
            .sort((x, y) => y.internalDate - x.internalDate);
          const offset = pageToken ? Number(pageToken) : 0;
          const page = all.slice(offset, offset + 100);
          return {
            messages: page.map((m) => ({ id: m.id, threadId: m.threadId })),
            nextPageToken: offset + 100 < all.length ? String(offset + 100) : null,
          };
        },
        async getMeta(messageId): Promise<MessageMeta> {
          const b = mailbox();
          const m = message(b, messageId);
          return {
            id: m.id,
            threadId: m.threadId,
            labelIds: [...m.labelIds],
            internalDate: m.internalDate,
            sizeEstimate: m.raw.length,
            headers: rawHeaders(m.raw),
          };
        },
        async getRaw(messageId) {
          const b = mailbox();
          const m = message(b, messageId);
          return {
            id: m.id,
            threadId: m.threadId,
            labelIds: [...m.labelIds],
            internalDate: m.internalDate,
            raw: m.raw,
          };
        },
        async getAttachment(messageId, attachmentId) {
          const b = mailbox();
          const data = message(b, messageId).attachments.get(attachmentId);
          if (!data) throw new GmailError("not_found", "no such attachment");
          return data;
        },
        async listLabels() {
          return [...mailbox().labels];
        },
        async modify(messageIds, add, remove) {
          const b = mailbox();
          for (const id of messageIds) setLabels(b, message(b, id), add, remove);
        },
        async findByMessageId(rfcMessageId) {
          const b = mailbox();
          for (const m of b.messages.values()) {
            const own = rawHeaders(m.raw)["message-id"]?.replace(/[<>]/g, "");
            if (own && own === rfcMessageId.replace(/[<>]/g, "")) return m.id;
          }
          return null;
        },
        async send(raw, threadId) {
          const b = mailbox();
          const loss = lost.get(b.email);
          lost.delete(b.email);
          const { id, threadId: t } = fake.deliver(b.email, {
            raw: loss?.newMessageId
              ? raw.toString("latin1").replace(/^Message-ID: .*$/im, "Message-ID: <own@gmail>")
              : raw,
            labelIds: ["SENT"],
            ...(threadId ? { threadId } : {}),
          });
          sent.push({ email: b.email, raw, ...(threadId ? { threadId } : {}), id });
          if (loss) throw new GmailError("unavailable", "answer lost");
          return { id, threadId: t };
        },
      };
    },
  };
  return fake;
}
