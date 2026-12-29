/**
 * In-memory IMAP mailboxes for tests and the local demo (ADR-112). They keep
 * folders, UIDs and read marks like a real server, so the sync, moves and
 * sending run against them. Any password but `wrong` opens a mailbox.
 */
import {
  type Envelope,
  type FolderRole,
  type ImapGateway,
  type ImapSession,
  MailProviderError,
  type MailProviderErrorCode,
} from "./types";

interface FakeMail {
  uid: number;
  seen: boolean;
  internalDate: number;
  raw: Buffer;
}

interface FakeFolder {
  role: FolderRole | null;
  uidValidity: number;
  uidNext: number;
  mails: FakeMail[];
}

type Box = Map<string, FakeFolder>;

export interface FakeZoho extends ImapGateway {
  /** Puts a message into a folder (made when missing); returns its UID. */
  deliver(
    address: string,
    folder: string,
    raw: Buffer | string,
    options?: { seen?: boolean; internalDate?: number },
  ): number;
  /** Moves a message as if done in Zoho. */
  moveThere(address: string, from: string, uid: number, to: string): number;
  /** The server numbers the folder anew. */
  renumber(address: string, folder: string): void;
  folder(address: string, folder: string): readonly Readonly<FakeMail>[];
  mark(address: string, folder: string, uid: number, seen: boolean): void;
  remove(address: string, folder: string, uid: number): void;
  readonly sent: Array<{ address: string; raw: Buffer; to: readonly string[] }>;
  /** The next N operations of a mailbox fail with this code. */
  failNext(address: string, code: MailProviderErrorCode, times?: number): void;
  /** The next listing of a folder comes back empty, as from a server in trouble. */
  blankNextListing(address: string, folder: string): void;
  /** How the next send of a mailbox goes wrong. */
  nextSend(
    address: string,
    how: { lost: "delivered" | "undelivered" } | { refuse: string[] } | { lateCopy: true },
  ): void;
  /** Sessions opened and not closed. */
  readonly openSessions: number;
  /** Folder listings asked for so far. */
  readonly listings: number;
}

const START: Record<string, FolderRole> = { INBOX: "inbox", Sent: "sent", Trash: "trash" };

const headerOf = (raw: Buffer, name: string) =>
  new RegExp(`^${name}:\\s*(.*)$`, "im").exec(
    raw.toString("utf8").split(/\r?\n\r?\n/)[0] ?? "",
  )?.[1];

export function createFakeZoho(now: () => number = Date.now): FakeZoho {
  const boxes = new Map<string, Box>();
  const failures = new Map<string, { code: MailProviderErrorCode; times: number }>();
  const blank = new Set<string>();
  const sends = new Map<string, Parameters<FakeZoho["nextSend"]>[1]>();
  const sent: FakeZoho["sent"] = [];
  let validity = 100;
  let opened = 0;
  let listings = 0;

  const newFolder = (role: FolderRole | null): FakeFolder => ({
    role,
    uidValidity: ++validity,
    uidNext: 1,
    mails: [],
  });
  function boxOf(address: string): Box {
    const known = boxes.get(address);
    if (known) return known;
    const box: Box = new Map(Object.entries(START).map(([n, role]) => [n, newFolder(role)]));
    boxes.set(address, box);
    return box;
  }
  function folderOf(address: string, name: string): FakeFolder {
    const f = boxOf(address).get(name);
    if (!f) throw new MailProviderError("unavailable", "no such folder");
    return f;
  }
  function put(f: FakeFolder, mail: Omit<FakeMail, "uid">): number {
    f.mails.push({ ...mail, uid: f.uidNext });
    return f.uidNext++;
  }
  function take(f: FakeFolder, uid: number): FakeMail | undefined {
    const mail = f.mails.find((m) => m.uid === uid);
    f.mails = f.mails.filter((m) => m !== mail);
    return mail;
  }

  function session(address: string, password: string): ImapSession {
    let closed = false;
    opened += 1;
    const step = () => {
      if (closed) throw new Error("the session is closed");
      const f = failures.get(address);
      if (f && f.times > 0) {
        f.times -= 1;
        throw new MailProviderError(f.code, "asked to fail");
      }
      if (password === "wrong") throw new MailProviderError("invalid_grant", "wrong password");
    };
    const current = (path: string, uidValidity: string) => {
      const f = folderOf(address, path);
      return String(f.uidValidity) === uidValidity ? f : null;
    };
    const listing = (f: FakeFolder, mails: readonly FakeMail[]) => ({
      uidValidity: String(f.uidValidity),
      messages: mails.map(({ raw, ...m }) => ({ ...m, size: raw.length })),
    });

    return {
      async verify() {
        step();
      },
      async folders() {
        step();
        return [...boxOf(address)].map(([path, f]) => ({
          path,
          role: f.role,
          state: [
            f.uidValidity,
            f.uidNext,
            f.mails.length,
            f.mails.filter((m) => !m.seen).length,
          ].join(":"),
        }));
      },
      async list(path, since) {
        step();
        listings += 1;
        const f = folderOf(address, path);
        if (blank.delete(`${address}/${path}`)) return listing(f, []);
        return listing(
          f,
          f.mails.filter((m) => m.internalDate >= since.getTime()),
        );
      },
      async headers(path, uidValidity, uids) {
        step();
        const mails = current(path, uidValidity)?.mails ?? [];
        return new Map(
          mails
            .filter((m) => uids.includes(m.uid))
            .map((m) => {
              const end = m.raw.indexOf("\r\n\r\n");
              return [m.uid, end === -1 ? m.raw : m.raw.subarray(0, end)];
            }),
        );
      },
      async raw(path, uidValidity, uid) {
        step();
        return current(path, uidValidity)?.mails.find((m) => m.uid === uid)?.raw ?? null;
      },
      async setSeen(path, uidValidity, uids, seen) {
        step();
        for (const m of current(path, uidValidity)?.mails ?? []) {
          if (uids.includes(m.uid)) m.seen = seen;
        }
      },
      async move(path, uidValidity, uids, to) {
        step();
        const from = current(path, uidValidity);
        if (!from) return null;
        const target = folderOf(address, to);
        const moved = new Map<number, number>();
        for (const uid of uids) {
          const mail = take(from, uid);
          if (mail) moved.set(uid, put(target, mail));
        }
        return { uidValidity: String(target.uidValidity), uids: moved };
      },
      async ensureFolder(role) {
        step();
        const box = boxOf(address);
        const found = [...box].find(([, f]) => f.role === role)?.[0];
        if (found) return found;
        const name = role[0]!.toUpperCase() + role.slice(1);
        box.set(name, newFolder(role));
        return name;
      },
      async findByHeader(path, header, value) {
        step();
        const f = folderOf(address, path);
        return listing(
          f,
          f.mails.filter((m) => headerOf(m.raw, header)?.includes(value)),
        );
      },
      async send(raw: Buffer, envelope: Envelope) {
        step();
        const how = sends.get(address);
        sends.delete(address);
        const lost = how && "lost" in how ? how.lost : null;
        if (lost !== "undelivered") {
          sent.push({ address, raw, to: envelope.to });
          const copy = { raw, seen: true, internalDate: now() };
          if (!(how && "lateCopy" in how)) put(folderOf(address, "Sent"), copy);
        }
        if (lost) throw new MailProviderError("unconfirmed", "the answer was lost");
        return { refused: how && "refuse" in how ? how.refuse : [] };
      },
      async close() {
        if (!closed) opened -= 1;
        closed = true;
      },
    };
  }

  return {
    sent,
    open: ({ address, password }) => session(address.toLowerCase(), password),
    get openSessions() {
      return opened;
    },
    get listings() {
      return listings;
    },
    deliver(address, folder, raw, options = {}) {
      const box = boxOf(address);
      if (!box.has(folder)) box.set(folder, newFolder(null));
      return put(box.get(folder)!, {
        raw: Buffer.from(raw),
        seen: options.seen ?? false,
        internalDate: options.internalDate ?? now(),
      });
    },
    moveThere(address, from, uid, to) {
      const box = boxOf(address);
      if (!box.has(to)) box.set(to, newFolder(null));
      return put(box.get(to)!, take(folderOf(address, from), uid)!);
    },
    renumber(address, folder) {
      const f = folderOf(address, folder);
      f.uidValidity = ++validity;
      f.mails = f.mails.map((m, i) => ({ ...m, uid: i + 1 }));
      f.uidNext = f.mails.length + 1;
    },
    folder: (address, folder) => folderOf(address, folder).mails,
    mark(address, folder, uid, seen) {
      folderOf(address, folder).mails.find((m) => m.uid === uid)!.seen = seen;
    },
    remove(address, folder, uid) {
      take(folderOf(address, folder), uid);
    },
    failNext: (address, code, times = 1) => void failures.set(address, { code, times }),
    blankNextListing: (address, folder) => void blank.add(`${address}/${folder}`),
    nextSend: (address, how) => void sends.set(address, how),
  };
}
