/**
 * Gmail adapter (ADR-065): Google OAuth 2.0 with PKCE and the Gmail REST API
 * over plain `fetch`, no Google SDK. Used only by the worker; the web process
 * builds the consent URL (`authUrl`, pure) and nothing else. Every answer is
 * parsed with Zod; failures carry a stable `GmailError` code and never a
 * token, an address or mail content. Hosts are fixed constants, never taken
 * from configuration or from an answer.
 */
import { randomUUID } from "node:crypto";

import { z } from "zod";

import {
  type AuthUrlParams,
  GmailError,
  type GmailLabel,
  type GrantedTokens,
  type HistoryChange,
  type HistoryPage,
  type MailboxClient,
  type MailboxGateway,
  type MailboxProfile,
  type MessageListPage,
  type MessageMeta,
  type RawMessage,
  type SentMessage,
} from "./types";

export interface GmailConfig {
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const UPLOAD_API = "https://gmail.googleapis.com/upload/gmail/v1/users/me";
/** Larger messages go through Google's upload address (guide: multipart upload). */
const JSON_SEND_BYTES = 3 * 1024 * 1024;
/** Sending 25 MB takes longer than the small calls. */
const SEND_TIMEOUT_MS = 120_000;

export const GMAIL_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.modify",
] as const;

/**
 * A Message-ID made safe for a Gmail search: only the `<...>` part, without
 * whitespace, quotes, braces or parentheses (search operators).
 */
export function searchableMessageId(value: string): string {
  const bracketed = /<[^<>]*>/.exec(value)?.[0] ?? value;
  return bracketed.replace(/[\s"'{}()]/g, "");
}

/** Reads a body up to `limit` bytes; null when it is larger (checked before and while reading). */
async function readCapped(response: Response, limit: number): Promise<string | null> {
  const declared = Number(response.headers.get("content-length") ?? "NaN");
  if (Number.isFinite(declared) && declared > limit) {
    await response.body?.cancel().catch(() => undefined);
    return null;
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** Headers the sync reads before deciding whether to fetch a body. */
export const META_HEADERS = [
  "From",
  "To",
  "Cc",
  "Bcc",
  "Reply-To",
  "Delivered-To",
  "Subject",
  "Date",
  "Message-ID",
  "In-Reply-To",
  "References",
  "X-Lift-Message-Id",
] as const;

const ATTEMPTS = 4;
/** Token, profile, list and label answers are small JSON. */
const SMALL_ANSWER_BYTES = 2 * 1024 * 1024;
/** A raw message or attachment is base64 of at most Gmail's 25 MB (plus headroom). */
const LARGE_ANSWER_BYTES = 48 * 1024 * 1024;
const BATCH_MODIFY_MAX = 1000;
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

const tokenAnswer = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  id_token: z.string().optional(),
});
const idClaims = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number(),
  email: z.email(),
  email_verified: z.boolean().optional(),
});
const profileAnswer = z.object({ emailAddress: z.email(), historyId: z.string() });
const msgRef = z.object({ id: z.string(), threadId: z.string() });
const historyMsg = msgRef.extend({ labelIds: z.array(z.string()).optional() });
const historyAnswer = z.object({
  historyId: z.string(),
  nextPageToken: z.string().optional(),
  history: z
    .array(
      z.object({
        messagesAdded: z.array(z.object({ message: historyMsg })).optional(),
        messagesDeleted: z.array(z.object({ message: historyMsg })).optional(),
        labelsAdded: z.array(z.object({ message: historyMsg })).optional(),
        labelsRemoved: z.array(z.object({ message: historyMsg })).optional(),
      }),
    )
    .optional(),
});
const listAnswer = z.object({
  messages: z.array(msgRef).optional(),
  nextPageToken: z.string().optional(),
});
const metaAnswer = msgRef.extend({
  labelIds: z.array(z.string()).optional(),
  internalDate: z.string().regex(/^\d+$/),
  sizeEstimate: z.number().int().nonnegative(),
  payload: z.object({
    headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
  }),
});
const rawAnswer = msgRef.extend({
  labelIds: z.array(z.string()).optional(),
  internalDate: z.string().regex(/^\d+$/),
  raw: z.string(),
});
const attachmentAnswer = z.object({ data: z.string() });
const labelsAnswer = z.object({
  labels: z
    .array(z.object({ id: z.string(), name: z.string(), type: z.enum(["system", "user"]) }))
    .optional(),
});

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function parse<T>(schema: z.ZodType<T>, body: unknown, what: string): T {
  const r = schema.safeParse(body);
  if (!r.success) throw new GmailError("bad_response", `unexpected ${what} answer`);
  return r.data;
}

/**
 * The ID token came straight from Google's token endpoint over TLS, so its
 * payload is read without a signature check (Google's OpenID Connect guide);
 * its issuer, audience (our client) and expiry are still checked.
 */
function emailFromIdToken(idToken: string | undefined, clientId: string, nowMs: number): string {
  const payload = idToken?.split(".")[1];
  if (!payload) throw new GmailError("bad_response", "no ID token in the grant");
  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new GmailError("bad_response", "unreadable ID token");
  }
  const c = parse(idClaims, claims, "ID token");
  const audiences = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!ISSUERS.has(c.iss) || !audiences.includes(clientId) || c.exp * 1000 <= nowMs) {
    throw new GmailError("refused", "ID token not issued to this client");
  }
  if (c.email_verified !== true) throw new GmailError("refused", "address not verified by Google");
  return c.email.toLowerCase();
}

/** Google's two-part upload: the JSON metadata, then the raw message. */
function multipart(metadata: object, raw: Buffer): { contentType: string; body: Buffer } {
  const boundary = `lift-${randomUUID()}`;
  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
          `${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n`,
      ),
      raw,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]),
  };
}

function backoff(attempt: number): number {
  return 500 * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
}

export function createGmailGateway(config: GmailConfig): MailboxGateway {
  const doFetch = config.fetch ?? globalThis.fetch;
  const timeoutMs = config.timeoutMs ?? 15_000;
  const sleep = config.sleep ?? defaultSleep;
  const now = config.now ?? Date.now;

  interface CallOptions {
    /** Largest answer accepted, in bytes. */
    limit?: number;
    /** false for calls that must never be repeated (send): one attempt only. */
    retry?: boolean;
    timeoutMs?: number;
  }

  /** One HTTP exchange with retries on 429, 5xx and no answer; returns status and parsed JSON. */
  async function call(
    url: string,
    init: RequestInit,
    options: CallOptions = {},
  ): Promise<{ status: number; body: unknown }> {
    const attempts = options.retry === false ? 1 : ATTEMPTS;
    for (let attempt = 1; ; attempt++) {
      let response: Response;
      try {
        response = await doFetch(url, {
          ...init,
          signal: AbortSignal.timeout(options.timeoutMs ?? timeoutMs),
        });
      } catch {
        if (attempt >= attempts) throw new GmailError("unavailable", "Google did not answer");
        await sleep(backoff(attempt));
        continue;
      }
      if (response.status === 429 || response.status >= 500) {
        await response.body?.cancel().catch(() => undefined);
        if (attempt >= attempts) {
          throw response.status === 429
            ? new GmailError("rate_limited", "Google rate limit", 429)
            : new GmailError("unavailable", `Google answered ${response.status}`, response.status);
        }
        await sleep(backoff(attempt));
        continue;
      }
      let text: string | null;
      try {
        text =
          response.status === 204
            ? ""
            : await readCapped(response, options.limit ?? SMALL_ANSWER_BYTES);
      } catch {
        // The connection broke (or timed out) while the answer was arriving.
        if (attempt >= attempts) throw new GmailError("unavailable", "Google's answer was cut off");
        await sleep(backoff(attempt));
        continue;
      }
      if (text === null) {
        throw new GmailError("bad_response", "answer too large", response.status);
      }
      let body: unknown = null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          throw new GmailError("bad_response", "answer is not JSON", response.status);
        }
      }
      return { status: response.status, body };
    }
  }

  async function tokenRequest(form: Record<string, string>): Promise<z.infer<typeof tokenAnswer>> {
    const { status, body } = await call(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        ...form,
      }).toString(),
    });
    if (status >= 400) {
      const error = (body as { error?: unknown } | null)?.error;
      if (error === "invalid_grant") {
        throw new GmailError("invalid_grant", "Google refused the grant", status);
      }
      throw new GmailError("refused", `token endpoint answered ${status}`, status);
    }
    return parse(tokenAnswer, body, "token");
  }

  function forMailbox(refreshToken: string): MailboxClient {
    let access: { token: string; expiresAt: number } | null = null;

    async function accessToken(force: boolean): Promise<string> {
      if (!force && access && access.expiresAt > now() + 60_000) return access.token;
      const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
      access = { token: t.access_token, expiresAt: now() + (t.expires_in ?? 3600) * 1000 };
      return access.token;
    }

    async function api(
      path: string,
      init: {
        method?: string;
        query?: URLSearchParams;
        json?: unknown;
        /** A body that isn't JSON, sent to the upload address. */
        upload?: { contentType: string; body: Buffer };
        limit?: number;
        retry?: boolean;
        timeoutMs?: number;
      } = {},
    ): Promise<{ status: number; body: unknown }> {
      const qs = init.query?.toString();
      const url = `${init.upload ? UPLOAD_API : API}/${path}${qs ? `?${qs}` : ""}`;
      const contentType =
        init.upload?.contentType ?? (init.json === undefined ? null : "application/json");
      const body = init.upload
        ? new Uint8Array(init.upload.body)
        : init.json === undefined
          ? undefined
          : JSON.stringify(init.json);
      for (let retried = false; ; retried = true) {
        // The first call uses a cached token; after a 401 a fresh one is fetched once.
        const token = await accessToken(retried);
        const r = await call(
          url,
          {
            method: init.method ?? "GET",
            headers: {
              authorization: `Bearer ${token}`,
              ...(contentType ? { "content-type": contentType } : {}),
            },
            body,
          },
          { limit: init.limit, retry: init.retry, timeoutMs: init.timeoutMs },
        );
        if (r.status === 401 && !retried) continue;
        if (r.status === 404) throw new GmailError("not_found", "not found in Gmail", 404);
        if (r.status >= 400) {
          throw new GmailError("refused", `Gmail answered ${r.status}`, r.status);
        }
        return r;
      }
    }

    const seg = (s: string) => encodeURIComponent(s);

    return {
      async profile(): Promise<MailboxProfile> {
        const p = parse(profileAnswer, (await api("profile")).body, "profile");
        return { email: p.emailAddress.toLowerCase(), historyId: p.historyId };
      },

      async listHistory(startHistoryId, pageToken): Promise<HistoryPage> {
        const query = new URLSearchParams({ startHistoryId, maxResults: "500" });
        for (const t of ["messageAdded", "messageDeleted", "labelAdded", "labelRemoved"]) {
          query.append("historyTypes", t);
        }
        if (pageToken) query.set("pageToken", pageToken);
        let body: unknown;
        try {
          body = (await api("history", { query })).body;
        } catch (e) {
          if (e instanceof GmailError && e.code === "not_found") {
            throw new GmailError("cursor_expired", "history cursor expired", 404);
          }
          throw e;
        }
        const h = parse(historyAnswer, body, "history");
        const changes: HistoryChange[] = [];
        for (const record of h.history ?? []) {
          for (const { message: m } of record.messagesAdded ?? []) {
            changes.push({ kind: "added", messageId: m.id, threadId: m.threadId });
          }
          const relabelled = [...(record.labelsAdded ?? []), ...(record.labelsRemoved ?? [])];
          for (const { message: m } of relabelled) {
            changes.push({
              kind: "labels",
              messageId: m.id,
              threadId: m.threadId,
              labelIds: m.labelIds ?? [],
            });
          }
          for (const { message: m } of record.messagesDeleted ?? []) {
            changes.push({ kind: "deleted", messageId: m.id, threadId: m.threadId });
          }
        }
        return { changes, historyId: h.historyId, nextPageToken: h.nextPageToken ?? null };
      },

      async listMessages(q, pageToken): Promise<MessageListPage> {
        const query = new URLSearchParams({ q, maxResults: "100" });
        if (pageToken) query.set("pageToken", pageToken);
        const l = parse(listAnswer, (await api("messages", { query })).body, "message list");
        return { messages: l.messages ?? [], nextPageToken: l.nextPageToken ?? null };
      },

      async getMeta(messageId): Promise<MessageMeta> {
        const query = new URLSearchParams({ format: "metadata" });
        for (const h of META_HEADERS) query.append("metadataHeaders", h);
        const answer = await api(`messages/${seg(messageId)}`, { query });
        const m = parse(metaAnswer, answer.body, "message");
        const headers: Record<string, string> = {};
        for (const { name, value } of m.payload.headers ?? []) {
          const key = name.toLowerCase();
          // The first wins: a forged repeat of From or Reply-To is ignored.
          headers[key] ??= value;
        }
        return {
          id: m.id,
          threadId: m.threadId,
          labelIds: m.labelIds ?? [],
          internalDate: Number(m.internalDate),
          sizeEstimate: m.sizeEstimate,
          headers,
        };
      },

      async getRaw(messageId): Promise<RawMessage> {
        const query = new URLSearchParams({ format: "raw" });
        const answer = await api(`messages/${seg(messageId)}`, {
          query,
          limit: LARGE_ANSWER_BYTES,
        });
        const m = parse(rawAnswer, answer.body, "message");
        return {
          id: m.id,
          threadId: m.threadId,
          labelIds: m.labelIds ?? [],
          internalDate: Number(m.internalDate),
          raw: Buffer.from(m.raw, "base64url"),
        };
      },

      async getAttachment(messageId, attachmentId): Promise<Buffer> {
        const answer = await api(`messages/${seg(messageId)}/attachments/${seg(attachmentId)}`, {
          limit: LARGE_ANSWER_BYTES,
        });
        return Buffer.from(parse(attachmentAnswer, answer.body, "attachment").data, "base64url");
      },

      async listLabels(): Promise<GmailLabel[]> {
        return parse(labelsAnswer, (await api("labels")).body, "labels").labels ?? [];
      },

      async modify(messageIds, add, remove): Promise<void> {
        // Gmail takes at most 1000 ids per batchModify.
        for (let i = 0; i < messageIds.length; i += BATCH_MODIFY_MAX) {
          await api("messages/batchModify", {
            method: "POST",
            json: {
              ids: messageIds.slice(i, i + BATCH_MODIFY_MAX),
              addLabelIds: [...add],
              removeLabelIds: [...remove],
            },
          });
        }
      },

      async findByMessageId(rfcMessageId): Promise<string | null> {
        const query = new URLSearchParams({
          q: `rfc822msgid:${searchableMessageId(rfcMessageId)}`,
          maxResults: "1",
          includeSpamTrash: "true",
        });
        const l = parse(listAnswer, (await api("messages", { query })).body, "message list");
        return l.messages?.[0]?.id ?? null;
      },

      async send(raw, threadId): Promise<SentMessage> {
        // Never retried here: after a timeout Gmail may have sent it. The
        // worker looks it up by Message-ID (findByMessageId) before trying again.
        const once = { method: "POST", retry: false, timeoutMs: SEND_TIMEOUT_MS } as const;
        const thread = threadId ? { threadId } : {};
        const r =
          raw.length <= JSON_SEND_BYTES
            ? await api("messages/send", {
                ...once,
                json: { raw: raw.toString("base64url"), ...thread },
              })
            : await api("messages/send", {
                ...once,
                query: new URLSearchParams({ uploadType: "multipart" }),
                upload: multipart(thread, raw),
              });
        return parse(msgRef, r.body, "send");
      },
    };
  }

  return {
    authUrl(params: AuthUrlParams): string {
      const q = new URLSearchParams({
        client_id: config.clientId,
        redirect_uri: params.redirectUri,
        response_type: "code",
        scope: GMAIL_SCOPES.join(" "),
        access_type: "offline",
        prompt: "consent",
        state: params.state,
        code_challenge: params.codeChallenge,
        code_challenge_method: "S256",
      });
      if (params.loginHint) q.set("login_hint", params.loginHint);
      return `${AUTH_URL}?${q.toString()}`;
    },

    async exchangeCode(code, codeVerifier, redirectUri): Promise<GrantedTokens> {
      const t = await tokenRequest({
        grant_type: "authorization_code",
        code,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
      });
      if (!t.refresh_token) throw new GmailError("bad_response", "no refresh token in the grant");
      // Google's consent screen lets the user untick a permission.
      const granted = new Set((t.scope ?? "").split(" "));
      if (!GMAIL_SCOPES.every((s) => granted.has(s))) {
        throw new GmailError("refused", "the Gmail permission was not granted");
      }
      return {
        refreshToken: t.refresh_token,
        email: emailFromIdToken(t.id_token, config.clientId, now()),
        scope: t.scope ?? "",
      };
    },

    forMailbox,

    async revoke(refreshToken): Promise<void> {
      const { status, body } = await call(REVOKE_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: refreshToken }).toString(),
      });
      if (status < 400) return;
      // Google answers 400 invalid_token for a token that is already gone.
      if ((body as { error?: unknown } | null)?.error === "invalid_token") return;
      throw new GmailError("refused", `revoke answered ${status}`, status);
    },
  };
}
