/**
 * Zoho Mail over IMAP and SMTP (ADR-112). The hosts are fixed to Zoho's EU
 * data centre, certificates are checked, and neither library logs anything.
 * Every fault of the server or the connection leaves here as a
 * `MailProviderError`: the sync takes any other error for one bad message.
 */
import { Readable } from "node:stream";

import { type FetchMessageObject, ImapFlow, type ListResponse } from "imapflow";
import SMTPConnection from "nodemailer/lib/smtp-connection";

import {
  type FolderRole,
  type ImapAccount,
  type ImapFolder,
  type ImapGateway,
  type ImapListing,
  type ImapSession,
  MailProviderError,
} from "./types";

export interface ZohoServers {
  imap: { host: string; port: number };
  smtp: { host: string; port: number };
  /** Test servers only: a self-signed certificate for IMAP and no TLS for SMTP. */
  testServer?: boolean;
}

const EU_SERVERS: ZohoServers = {
  imap: { host: "imappro.zoho.eu", port: 993 },
  smtp: { host: "smtppro.zoho.eu", port: 465 },
};

const CONNECT_MS = 15_000;
const IDLE_MS = 60_000;
/** UIDs per FETCH command. */
const CHUNK = 500;
/** The headers the sync identifies and files a message by. */
const HEADERS = ["message-id", "from", "date", "subject", "references", "in-reply-to"];
const ROLES: Readonly<Record<string, FolderRole>> = {
  "\\Inbox": "inbox",
  "\\Sent": "sent",
  "\\Archive": "archive",
  "\\Trash": "trash",
};
/** Never platform mail: drafts, spam, and Zoho's templates and outbox. */
const SKIPPED_USES = new Set(["\\Drafts", "\\Junk", "\\All", "\\Flagged"]);
const SKIPPED_NAMES = new Set(["templates", "outbox", "drafts", "spam", "junk"]);
const NEW_FOLDER: Record<FolderRole, string> = {
  inbox: "INBOX",
  sent: "Sent",
  archive: "Archive",
  trash: "Trash",
};

function chunks<T>(list: readonly T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

interface ImapFault {
  authenticationFailed?: boolean;
  serverResponseCode?: string;
  responseText?: string;
}

/** Sign-in answers that mean the password is wrong or no longer valid (RFC 5530). */
const WRONG_PASSWORD = new Set(["AUTHENTICATIONFAILED", "AUTHORIZATIONFAILED", "EXPIRED"]);
/** The same in words, from a server that gives no code. */
const WRONG_PASSWORD_TEXT = /invalid credential|password|authentication fail/i;
const TEMPORARY_TEXT = /too many|temporar|try again|later/i;

function imapError(error: unknown): MailProviderError {
  if (error instanceof MailProviderError) return error;
  const fault = (error ?? {}) as ImapFault;
  if (fault.authenticationFailed) {
    const text = fault.responseText ?? "";
    if (/enable imap/i.test(text)) {
      return new MailProviderError("imap_off", "IMAP is switched off for the mailbox");
    }
    // Only a sure answer stops the mailbox until someone connects it again.
    const wrong =
      WRONG_PASSWORD.has(fault.serverResponseCode?.toUpperCase() ?? "") ||
      WRONG_PASSWORD_TEXT.test(text);
    return wrong && !TEMPORARY_TEXT.test(text)
      ? new MailProviderError("invalid_grant", "the mail server refused the password")
      : new MailProviderError("unavailable", "sign-in is not possible right now");
  }
  return new MailProviderError("unavailable", "the mail server could not be reached");
}

function smtpError(error: unknown, handedOver: boolean): MailProviderError {
  const { code, responseCode } = (error ?? {}) as { code?: string; responseCode?: number };
  if (code === "EAUTH" && !(responseCode && responseCode < 500)) {
    return new MailProviderError("invalid_grant", "the sending server refused the password");
  }
  // An answer from the server is final either way; without one, only the stage tells.
  if (responseCode !== undefined && responseCode >= 500) {
    return new MailProviderError("refused", "the sending server refused the message");
  }
  if (responseCode !== undefined && responseCode >= 400) {
    return new MailProviderError("rate_limited", "the sending server asked to wait");
  }
  return handedOver
    ? new MailProviderError("unconfirmed", "the answer to a sent message was lost")
    : new MailProviderError("unavailable", "the sending server could not be reached");
}

function stateOf({ status }: ListResponse): string | null {
  const parts = [status?.uidValidity, status?.uidNext, status?.messages, status?.unseen];
  return parts.every((p) => p !== undefined) ? parts.join(":") : null;
}

/** Runs `work` on a signed-in SMTP connection. */
async function withSmtp<T>(
  servers: ZohoServers,
  account: ImapAccount,
  work: (c: SMTPConnection) => Promise<T>,
  handedOver: () => boolean = () => false,
): Promise<T> {
  const c = new SMTPConnection({
    ...servers.smtp,
    secure: !servers.testServer,
    ignoreTLS: servers.testServer ?? false,
    connectionTimeout: CONNECT_MS,
    greetingTimeout: CONNECT_MS,
    socketTimeout: IDLE_MS,
  });
  try {
    // The connection reports a break through its event, whatever was being awaited.
    return await new Promise<T>((resolve, reject) => {
      c.on("error", reject);
      c.on("end", () => reject(new Error("the connection ended")));
      c.connect((failed) => {
        if (failed) return reject(failed);
        c.login({ credentials: { user: account.address, pass: account.password } }, (refused) =>
          refused ? reject(refused) : void work(c).then(resolve, reject),
        );
      });
    });
  } catch (error) {
    throw smtpError(error, handedOver());
  } finally {
    c.close();
  }
}

export function createZohoGateway(servers: ZohoServers = EU_SERVERS): ImapGateway {
  return { open: (account) => openSession(servers, account) };
}

function openSession(servers: ZohoServers, account: ImapAccount): ImapSession {
  let connecting: Promise<ImapFlow> | null = null;
  let known: ImapFolder[] | null = null;

  async function connect(): Promise<ImapFlow> {
    const client = new ImapFlow({
      ...servers.imap,
      secure: true,
      ...(servers.testServer ? { tls: { rejectUnauthorized: false } } : {}),
      auth: { user: account.address, pass: account.password },
      logger: false,
      disableAutoIdle: true,
      connectionTimeout: CONNECT_MS,
      greetingTimeout: CONNECT_MS,
      socketTimeout: IDLE_MS,
    });
    // Commands reject by themselves; without a listener the event would end the process.
    client.on("error", () => undefined);
    await client.connect();
    return client;
  }

  /** Any fault inside `work` is the provider's, never a bad message's. */
  async function onServer<T>(work: (client: ImapFlow) => Promise<T>): Promise<T> {
    try {
      return await work(await (connecting ??= connect()));
    } catch (error) {
      throw imapError(error);
    }
  }

  /** Runs `work` with the folder open and its current UIDVALIDITY. */
  function inFolder<T>(
    path: string,
    readOnly: boolean,
    work: (client: ImapFlow, uidValidity: string, exists: number) => Promise<T>,
  ): Promise<T> {
    return onServer(async (client) => {
      const lock = await client.getMailboxLock(path, { readOnly });
      try {
        const box = client.mailbox;
        if (!box || !box.uidValidity) {
          throw new MailProviderError("bad_response", "a folder came without its UIDVALIDITY");
        }
        return await work(client, String(box.uidValidity), box.exists);
      } finally {
        lock.release();
      }
    });
  }

  async function fetchAll(
    client: ImapFlow,
    uids: readonly number[],
    query: Parameters<ImapFlow["fetchAll"]>[1],
  ): Promise<FetchMessageObject[]> {
    const out: FetchMessageObject[] = [];
    for (const part of chunks(uids)) {
      out.push(...(await client.fetchAll(part.join(","), { ...query, uid: true }, { uid: true })));
    }
    return out;
  }

  async function entries(
    client: ImapFlow,
    uidValidity: string,
    query: Parameters<ImapFlow["search"]>[0],
  ): Promise<ImapListing> {
    const uids = await client.search(query, { uid: true });
    if (!uids) throw new MailProviderError("bad_response", "a folder could not be searched");
    if (uids.length === 0) return { uidValidity, messages: [] };
    const rows = await fetchAll(client, uids, { flags: true, internalDate: true, size: true });
    return {
      uidValidity,
      messages: rows.map((r) => {
        const at = new Date(r.internalDate ?? Number.NaN).getTime();
        if (!r.flags || !Number.isFinite(at)) {
          throw new MailProviderError("bad_response", "a message came without flags or a date");
        }
        return { uid: r.uid, seen: r.flags.has("\\Seen"), internalDate: at, size: r.size ?? 0 };
      }),
    };
  }

  async function folders(): Promise<ImapFolder[]> {
    if (known) return known;
    const listed = await onServer((client) =>
      client.list({
        statusQuery: { uidValidity: true, uidNext: true, messages: true, unseen: true },
      }),
    );
    const taken = new Set<FolderRole>();
    const out: ImapFolder[] = [];
    for (const f of listed) {
      const use = f.path.toUpperCase() === "INBOX" ? "\\Inbox" : (f.specialUse ?? "");
      const top = f.parent.length === 0;
      if (f.flags.has("\\Noselect") || f.flags.has("\\NonExistent")) continue;
      if (SKIPPED_USES.has(use) || (top && !use && SKIPPED_NAMES.has(f.name.toLowerCase()))) {
        continue;
      }
      const role = ROLES[use];
      out.push({ path: f.path, role: role && !taken.has(role) ? role : null, state: stateOf(f) });
      if (role) taken.add(role);
    }
    if (!taken.has("inbox")) {
      throw new MailProviderError("bad_response", "the mailbox lists no inbox");
    }
    known = out;
    return out;
  }

  return {
    async verify() {
      await folders();
      await withSmtp(servers, account, async () => undefined);
    },

    folders,

    list: (path, since) =>
      inFolder(path, true, async (client, uidValidity, exists) =>
        exists === 0 ? { uidValidity, messages: [] } : entries(client, uidValidity, { since }),
      ),

    headers: (path, uidValidity, uids) =>
      inFolder(path, true, async (client, current) => {
        const out = new Map<number, Buffer>();
        if (current !== uidValidity || uids.length === 0) return out;
        for (const r of await fetchAll(client, uids, { headers: HEADERS })) {
          if (r.headers) out.set(r.uid, r.headers);
        }
        return out;
      }),

    raw: (path, uidValidity, uid) =>
      inFolder(path, true, async (client, current, exists) => {
        if (current !== uidValidity || exists === 0) return null;
        const r = await client.fetchOne(String(uid), { uid: true, source: true }, { uid: true });
        return r && r.source ? r.source : null;
      }),

    setSeen: (path, uidValidity, uids, seen) =>
      inFolder(path, false, async (client, current) => {
        if (current !== uidValidity) return;
        for (const part of chunks(uids)) {
          const change = seen ? client.messageFlagsAdd : client.messageFlagsRemove;
          if (!(await change.call(client, part.join(","), ["\\Seen"], { uid: true }))) {
            throw new MailProviderError("bad_response", "read marks could not be changed");
          }
        }
      }),

    move: (path, uidValidity, uids, to) =>
      inFolder(path, false, async (client, current) => {
        if (current !== uidValidity) return null;
        const moved = new Map<number, number>();
        let target: string | null = null;
        for (const part of chunks(uids)) {
          const r = await client.messageMove(part.join(","), to, { uid: true });
          if (!r) throw new MailProviderError("bad_response", "messages could not be moved");
          if (r.uidMap && r.uidValidity) {
            target = String(r.uidValidity);
            for (const [from, now] of r.uidMap) moved.set(from, now);
          }
        }
        return target ? { uidValidity: target, uids: moved } : null;
      }),

    async ensureFolder(role) {
      const found = (await folders()).find((f) => f.role === role);
      if (found) return found.path;
      const { path } = await onServer((client) => client.mailboxCreate(NEW_FOLDER[role]));
      known = [...(known ?? []).filter((f) => f.path !== path), { path, role, state: null }];
      return path;
    },

    findByHeader: (path, header, value) =>
      inFolder(path, true, async (client, uidValidity, exists) =>
        exists === 0
          ? { uidValidity, messages: [] }
          : entries(client, uidValidity, { header: { [header]: value } }),
      ),

    async send(raw, envelope) {
      // The server asks for the text last of all: before that nothing can have been sent.
      let handedOver = false;
      const source = Readable.from(
        (function* () {
          handedOver = true;
          yield raw;
        })(),
      );
      return withSmtp(
        servers,
        account,
        (c) =>
          new Promise((resolve, reject) => {
            c.send({ from: envelope.from, to: [...envelope.to] }, source, (error, info) =>
              error ? reject(error) : resolve({ refused: info.rejected.map(String) }),
            );
          }),
        () => handedOver,
      );
    },

    async close() {
      const client = await connecting?.catch(() => null);
      connecting = null;
      if (!client) return;
      await client.logout().catch(() => client.close());
    },
  };
}
