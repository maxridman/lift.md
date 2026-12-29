/**
 * What the worker does with a mailbox besides syncing it, the same for every
 * provider: read a message, apply a label change, find and send a message
 * (ADR-065 for Gmail, ADR-112 for Zoho).
 */
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";

import * as loc from "../db/locations";
import type { MailboxRow, SealedRow } from "../db/mailboxes";
import { groupBy, headersOf, messageKeyOf } from "../engine/imap";
import {
  gatewayErrorCode,
  type ImapFolder,
  type ImapGateway,
  type ImapSession,
  type MailboxClient,
  type MailboxGateway,
  type MailGatewayErrorCode,
} from "../ports";
import { OWN_ID_HEADER } from "./build-mime";

/** The providers this environment reaches; a missing one leaves its mailboxes waiting. */
export interface MailServers {
  box: SecretBox;
  gateway?: Pick<MailboxGateway, "forMailbox"> | null | undefined;
  imap?: ImapGateway | null | undefined;
}

export interface OutgoingMail {
  raw: Buffer;
  from: string;
  /** Everyone it goes to, Bcc included. */
  recipients: readonly string[];
  /** The provider's id of the conversation it answers in. */
  threadId: string | undefined;
}

export interface MailClient {
  /** The message as it was received; `not_found` when the mailbox no longer has it. */
  raw(id: string): Promise<Buffer>;
  /** Its threading headers, names lowercased; none when the mailbox no longer has it. */
  headers(id: string): Promise<Record<string, string>>;
  modify(ids: readonly string[], add: readonly string[], remove: readonly string[]): Promise<void>;
  /** The id of a message of ours that an earlier attempt did send, or null. */
  findSent(outgoingId: string, messageId: string): Promise<string | null>;
  send(mail: OutgoingMail): Promise<{ id: string; refused: string[] }>;
}

export const secretContext = (mailboxId: string) => `mail:mailbox:${mailboxId}`;

/** A fault told in the ports' words, like an adapter's own errors. */
export class ProviderFault extends Error {
  override readonly name = "MailProviderError";
  constructor(readonly code: MailGatewayErrorCode) {
    super(code);
  }
}

export function gmailOf(deps: MailServers, m: MailboxRow, sealed: SealedRow): MailboxClient {
  if (!deps.gateway) throw new ProviderFault("unavailable");
  return deps.gateway.forMailbox(deps.box.open(sealed, secretContext(m.id)));
}

export function imapOf(deps: MailServers, m: MailboxRow, sealed: SealedRow): ImapSession {
  if (!deps.imap) throw new ProviderFault("unavailable");
  const password = deps.box.open(sealed, secretContext(m.id));
  return deps.imap.open({ address: m.address, password });
}

/** Runs `use` with the mailbox's client and closes the connection afterwards. */
export async function withMailbox<T>(
  db: Db,
  deps: MailServers,
  m: MailboxRow,
  sealed: SealedRow,
  work: (client: MailClient) => Promise<T>,
): Promise<T> {
  if (m.provider !== "zoho") return work(gmailClient(gmailOf(deps, m, sealed)));
  const session = imapOf(deps, m, sealed);
  try {
    return await work(imapClient(db, m, session));
  } finally {
    await session.close();
  }
}

/** Recent sent messages read when the Message-ID search finds nothing. */
const LOOKBACK = 25;

function gmailClient(client: MailboxClient): MailClient {
  const headers = async (id: string) => {
    try {
      return (await client.getMeta(id)).headers;
    } catch (error) {
      if (gatewayErrorCode(error) === "not_found") return {};
      throw error;
    }
  };
  return {
    raw: async (id) => (await client.getRaw(id)).raw,
    headers,
    modify: (ids, add, remove) => client.modify(ids, add, remove),
    async findSent(outgoingId, messageId) {
      const found = await client.findByMessageId(messageId);
      if (found) return found;
      // Gmail can replace the Message-ID; our own header stays.
      const { messages } = await client.listMessages("in:sent newer_than:3d");
      for (const { id } of messages.slice(0, LOOKBACK)) {
        if ((await headers(id))[OWN_ID_HEADER.toLowerCase()] === outgoingId) return id;
      }
      return null;
    },
    async send({ raw, threadId }) {
      return { id: (await client.send(raw, threadId)).id, refused: [] };
    },
  };
}

function imapClient(db: Db, m: MailboxRow, session: ImapSession): MailClient {
  /** Where a message was last seen, then wherever its Message-ID is found now. */
  async function* placesOf(key: string): AsyncGenerator<loc.Place> {
    const known = await loc.selectLocationsOf(db, m.id, [key]);
    yield* known.sort((a, b) => Number(a.missing) - Number(b.missing));
    const id = (await loc.selectMessageIdentity(db, m.id, key))?.rfcMessageId;
    if (!id) return;
    for (const { path } of await session.folders()) {
      const { uidValidity, messages } = await session.findByHeader(path, "Message-ID", `<${id}>`);
      const uids = messages.map((x) => x.uid);
      const blocks = await session.headers(path, uidValidity, uids);
      for (const x of messages) {
        const block = blocks.get(x.uid);
        // The same Message-ID can be on another message.
        if (block && messageKeyOf(headersOf(block), x) === key) {
          yield { folder: path, uidValidity: Number(uidValidity), uid: x.uid };
        }
      }
    }
  }

  async function firstOf<T>(key: string, read: (p: loc.Place) => Promise<T | null>) {
    const folders = new Set((await session.folders()).map((f) => f.path));
    for await (const place of placesOf(key)) {
      // A folder that was renamed or deleted can't be opened.
      const got = folders.has(place.folder) ? await read(place) : null;
      if (got !== null) return got;
    }
    return null;
  }

  return {
    async raw(key) {
      const raw = await firstOf(key, (p) => session.raw(p.folder, `${p.uidValidity}`, p.uid));
      if (!raw) throw new ProviderFault("not_found");
      return raw;
    },
    async headers(key) {
      const block = await firstOf(
        key,
        async (p) =>
          (await session.headers(p.folder, `${p.uidValidity}`, [p.uid])).get(p.uid) ?? null,
      );
      return block ? headersOf(block) : {};
    },
    modify: (keys, add, remove) => modifyOverImap(db, m, session, keys, add, remove),
    async findSent(outgoingId, messageId) {
      const sent = (await session.folders()).find((f) => f.role === "sent");
      if (!sent) return null;
      for (const [header, value] of [
        [OWN_ID_HEADER, outgoingId],
        ["Message-ID", messageId],
      ] as const) {
        const { uidValidity, messages } = await session.findByHeader(sent.path, header, value);
        const found = messages[0];
        const block =
          found && (await session.headers(sent.path, uidValidity, [found.uid])).get(found.uid);
        if (found && block) return messageKeyOf(headersOf(block), found);
      }
      return null;
    },
    async send({ raw, from, recipients }) {
      const { refused } = await session.send(raw, { from, to: recipients });
      // The key its copy in the Sent folder will have when the sync reads it.
      const id = messageKeyOf(headersOf(raw), { internalDate: 0, size: raw.length });
      return { id, refused };
    },
  };
}

/** The folder a label change moves a copy to, or null when it stays. */
function targetOf(
  from: ImapFolder["role"],
  own: boolean,
  add: readonly string[],
  remove: readonly string[],
): "inbox" | "sent" | "archive" | "trash" | null {
  if (add.includes("TRASH")) return from === "trash" ? null : "trash";
  if (add.includes("INBOX")) {
    // Out of the trash, what the mailbox sent goes back to its sent mail.
    if (own) return from === "trash" ? "sent" : null;
    return from === "inbox" ? null : "inbox";
  }
  return remove.includes("INBOX") && from === "inbox" ? "archive" : null;
}

/**
 * Applies a change of labels to every copy of the messages. A place that is
 * out of date changes nothing on the server; the next sync brings back what
 * really holds.
 */
async function modifyOverImap(
  db: Db,
  m: MailboxRow,
  session: ImapSession,
  keys: readonly string[],
  add: readonly string[],
  remove: readonly string[],
): Promise<void> {
  const roles = new Map((await session.folders()).map((f) => [f.path, f.role]));
  const places = (await loc.selectLocationsOf(db, m.id, keys)).filter((p) => roles.has(p.folder));
  const seen = add.includes("UNREAD") ? false : remove.includes("UNREAD") ? true : null;
  const own = new Set<string>();
  if (add.includes("INBOX")) {
    for (const key of new Set(places.map((p) => p.messageKey))) {
      const identity = await loc.selectMessageIdentity(db, m.id, key);
      if (identity?.direction === "out") own.add(key);
    }
  }
  const groups = groupBy(places, (p) =>
    JSON.stringify([
      p.folder,
      p.uidValidity,
      targetOf(roles.get(p.folder) ?? null, own.has(p.messageKey), add, remove),
    ]),
  );
  for (const group of groups.values()) {
    const { folder, uidValidity, messageKey } = group[0]!;
    const uids = group.map((p) => p.uid);
    if (seen !== null) {
      await session.setSeen(folder, `${uidValidity}`, uids, seen);
      await loc.upsertLocations(
        db,
        group.map((p) => ({ ...p, seen })),
      );
    }
    const role = targetOf(roles.get(folder) ?? null, own.has(messageKey), add, remove);
    if (!role) continue;
    const to = await session.ensureFolder(role);
    const moved = await session.move(folder, `${uidValidity}`, uids, to);
    if (!moved) continue;
    // The new places first: a message without any is one the next sync has to find.
    const arrived = group.flatMap((p) => {
      const uid = moved.uids.get(p.uid);
      return uid === undefined
        ? []
        : [{ ...p, folder: to, uidValidity: Number(moved.uidValidity), uid, missing: false }];
    });
    await loc.upsertLocations(db, arrived);
    await loc.deleteLocations(
      db,
      m.id,
      group.filter((p) => moved.uids.has(p.uid)),
    );
  }
}
