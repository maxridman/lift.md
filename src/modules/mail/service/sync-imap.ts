/**
 * The Zoho sync (ADR-112): IMAP keeps no history of changes, so every run
 * compares what the folders hold now with the places stored last time
 * (`message_location`). New mail is copied oldest first, a batch per run, for
 * the last 90 days. A message goes away here only after two runs in a row did
 * not see it anywhere: moving it between folders, or a server that answers
 * half of a listing once, must not delete anything. Nothing is compared
 * unless every folder could be listed. The batch limits only what is
 * downloaded: every new place of a message already held is noted at once, so
 * many messages moved together are never taken for deleted.
 */
import * as loc from "../db/locations";
import * as q from "../db/sync";
import {
  answeredIds,
  conversationKeyOf,
  groupBy,
  headersOf,
  labelsOf,
  messageKeyOf,
} from "../engine/imap";
import { BACKFILL_DAYS } from "../engine/model";
import { flagsOf } from "../engine/rules";
import { type FolderRole, type ImapEntry, type ImapFolder, type ImapSession } from "../ports";
import { isMessageFault, storeMessage, type SyncRun } from "./store-message";

const DAY = 86_400_000;
/** The stored cursor once the 90 days have been copied. */
const FOLLOWING = "imap";
/** Near the edge of the 90 days a message leaves the listing by age, not because it was deleted. */
const EDGE_DAYS = 2;
/** Mail that arrived longer ago is old mail moved into the inbox: no bell. */
const NEWS_DAYS = 2;
/** A longer message is left in the mailbox (Zoho takes at most 40 MB with attachments). */
const MAX_IMAP_BYTES = 60 * 1024 * 1024;
/** Folders that look unchanged are listed again this often all the same. */
const RELIST_MS = 15 * 60 * 1000;

/** By mailbox: when all folders were last listed, and each one's state after the last run. */
export type FolderStates = Map<string, { listedAt: number; states: ReadonlyMap<string, string> }>;

export interface ImapSyncOptions {
  session: ImapSession;
  /** New messages copied at most. */
  batch: number;
  now: Date;
  states?: FolderStates | undefined;
}

interface Found extends ImapEntry {
  folder: string;
  uidValidity: number;
}

const placeId = (p: loc.Place) => `${p.uidValidity}:${p.uid}:${p.folder}`;

export async function syncImap(
  run: SyncRun,
  options: ImapSyncOptions,
): Promise<{ cursor: string | undefined; done: boolean }> {
  const { session, now } = options;
  run.following = run.mailbox.historyId === FOLLOWING;
  const since = new Date(now.getTime() - BACKFILL_DAYS * DAY);
  const folders = await session.folders();
  const last = run.following ? options.states?.get(run.mailbox.id) : undefined;
  const relist = !last || now.getTime() - last.listedAt >= RELIST_MS;
  const unchanged = new Set(
    folders
      .filter((f) => !relist && f.state !== null && last.states.get(f.path) === f.state)
      .map((f) => f.path),
  );
  // Every folder looks as it did, and none has gone.
  if (last && unchanged.size === folders.length && last.states.size === folders.length) {
    return { cursor: FOLLOWING, done: true };
  }
  // Until the comparison is applied, nothing is remembered: a run cut short lists again.
  options.states?.delete(run.mailbox.id);

  const found = await listFolders(session, folders, unchanged, since);
  const stored = await loc.selectLocationsSince(run.db, run.mailbox.id, since, [...unchanged]);
  const changes = compare(found, stored, since);
  const roles = new Map(folders.map((f) => [f.path, f.role]));
  const { added, left, unread } = await copyMessages(run, options, changes.fresh, roles);
  // Out of the listing by age or moved: moved when it has a new place.
  const elsewhere = new Set(added);
  changes.gone.push(...changes.aged.filter((r) => elsewhere.has(r.messageKey)));
  if (unread > 0) {
    // A new place nobody could read may be where a missing message went: decided next time.
    changes.unseen.push(...changes.gone);
    changes.gone = [];
  }
  await applyChanges(run, changes, added, roles);

  const done = left === 0;
  // A place that could not be read is looked for again, so no folder counts as unchanged.
  if (done && unread === 0) {
    const unsettled = new Set(changes.unseen.map((p) => p.folder));
    options.states?.set(run.mailbox.id, {
      listedAt: relist ? now.getTime() : last.listedAt,
      states: new Map(
        folders.flatMap((f) => (f.state && !unsettled.has(f.path) ? [[f.path, f.state]] : [])),
      ),
    });
  }
  return { cursor: done ? FOLLOWING : undefined, done };
}

async function listFolders(
  session: ImapSession,
  folders: readonly ImapFolder[],
  unchanged: ReadonlySet<string>,
  since: Date,
): Promise<Found[]> {
  const out: Found[] = [];
  for (const { path } of folders) {
    if (unchanged.has(path)) continue;
    const { uidValidity, messages } = await session.list(path, since);
    for (const m of messages) {
      // The server searches by whole days; the stored places are read by the exact time.
      if (m.internalDate >= since.getTime()) {
        out.push({ ...m, folder: path, uidValidity: Number(uidValidity) });
      }
    }
  }
  return out;
}

interface Changes {
  /** Places not known yet, oldest mail first. */
  fresh: Found[];
  /** Known places whose read mark changed, or that are back. */
  changed: loc.LocationRow[];
  /** Not seen for the first time. */
  unseen: loc.LocationRow[];
  /** Not seen twice in a row. */
  gone: loc.LocationRow[];
  /** Not seen, but old enough to have left the listing by age. */
  aged: loc.LocationRow[];
}

function compare(
  found: readonly Found[],
  stored: readonly loc.LocationRow[],
  since: Date,
): Changes {
  const now = new Map(found.map((f) => [placeId(f), f]));
  const known = new Set(stored.map(placeId));
  const edge = since.getTime() + EDGE_DAYS * DAY;
  const out: Changes = {
    fresh: found
      .filter((f) => !known.has(placeId(f)))
      .sort((a, b) => a.internalDate - b.internalDate || a.uid - b.uid),
    changed: [],
    unseen: [],
    gone: [],
    aged: [],
  };
  for (const row of stored) {
    const entry = now.get(placeId(row));
    if (entry) {
      if (row.missing || entry.seen !== row.seen) {
        out.changed.push({ ...row, seen: entry.seen, missing: false });
      }
    } else if (row.internalDate.getTime() >= edge) {
      if (row.missing) out.gone.push(row);
      else out.unseen.push({ ...row, missing: true });
    } else {
      out.aged.push(row);
    }
  }
  return out;
}

interface Keyed {
  place: Found;
  headers: Record<string, string>;
  key: string;
}

/** Reads what identifies the messages at these places; one that left meanwhile is left out. */
async function identify(session: ImapSession, fresh: readonly Found[]): Promise<Keyed[]> {
  const blocks = new Map<string, Record<string, string>>();
  for (const places of groupBy(fresh, (f) => JSON.stringify([f.folder, f.uidValidity])).values()) {
    const { folder, uidValidity } = places[0]!;
    const uids = places.map((p) => p.uid);
    const headers = await session.headers(folder, `${uidValidity}`, uids);
    for (const p of places) {
      const block = headers.get(p.uid);
      if (block) blocks.set(placeId(p), headersOf(block));
    }
  }
  return fresh.flatMap((place) => {
    const headers = blocks.get(placeId(place));
    return headers ? [{ place, headers, key: messageKeyOf(headers, place) }] : [];
  });
}

/**
 * Notes the new places of messages held already, then copies new messages, a
 * batch at most, each with all its places. Answers the keys that got a place,
 * how many messages are left for the next run and how many places could not be read.
 */
async function copyMessages(
  run: SyncRun,
  { session, batch, now }: ImapSyncOptions,
  fresh: readonly Found[],
  roles: ReadonlyMap<string, FolderRole | null>,
): Promise<{ added: string[]; left: number; unread: number }> {
  const keyed = await identify(session, fresh);
  const copies = groupBy(keyed, (k) => k.key);
  const keys = [...copies.keys()];
  const held = await q.selectKnownGmailIds(run.db, run.mailbox.id, keys);
  const added = keys.filter((key) => held.has(key));
  const note = (list: readonly string[]) =>
    loc.upsertLocations(
      run.db,
      list.flatMap((key) =>
        copies.get(key)!.map(({ place }) => ({
          mailboxId: run.mailbox.id,
          folder: place.folder,
          uidValidity: place.uidValidity,
          uid: place.uid,
          messageKey: key,
          seen: place.seen,
          internalDate: new Date(place.internalDate),
        })),
      ),
    );
  await note(added);

  const missing = keys.filter((key) => !held.has(key));
  let unread = fresh.length - keyed.length;
  for (const key of missing.slice(0, batch)) {
    if (!(await copyMessage(run, session, copies.get(key)!, roles, now))) {
      unread += 1;
      continue;
    }
    // Only now: a run cut short before this finds the message again and stores nothing twice.
    await note([key]);
    added.push(key);
  }
  return { added, left: Math.max(0, missing.length - batch), unread };
}

/** False when the message is no longer there. One that can't be read or stored is skipped for good. */
async function copyMessage(
  run: SyncRun,
  session: ImapSession,
  copies: readonly Keyed[],
  roles: ReadonlyMap<string, FolderRole | null>,
  now: Date,
): Promise<boolean> {
  const { place, headers, key } = copies[0]!;
  if (place.size > MAX_IMAP_BYTES) {
    run.counts.skipped += 1;
    return true;
  }
  const raw = await session.raw(place.folder, `${place.uidValidity}`, place.uid);
  if (!raw) return false;
  const threadId =
    (await loc.selectConversationOf(run.db, run.mailbox.id, answeredIds(headers))) ??
    conversationKeyOf(headers, key);
  const recent = now.getTime() - place.internalDate < NEWS_DAYS * DAY;
  try {
    await storeMessage(
      { ...run, following: run.following && recent },
      {
        id: key,
        threadId,
        labelIds: labelsOf(
          copies.map((c) => ({ role: roles.get(c.place.folder) ?? null, seen: c.place.seen })),
        ),
        internalDate: place.internalDate,
        raw,
      },
    );
  } catch (error) {
    if (!isMessageFault(error)) throw error;
    run.counts.skipped += 1;
  }
  return true;
}

/** Applies the changes to the messages (new labels, or removed), then stores the places. */
async function applyChanges(
  run: SyncRun,
  changes: Changes,
  added: readonly string[],
  roles: ReadonlyMap<string, FolderRole | null>,
): Promise<void> {
  const { db, mailbox } = run;
  const moved = [...changes.changed, ...changes.unseen];
  const now = new Map(moved.map((r) => [placeId(r), r]));
  const gone = new Set(changes.gone.map(placeId));
  const touched = [...new Set([...added, ...[...moved, ...changes.gone].map((r) => r.messageKey)])];
  const places = groupBy(
    (await loc.selectLocationsOf(db, mailbox.id, touched))
      .filter((p) => !gone.has(placeId(p)))
      .map((p) => now.get(placeId(p)) ?? p),
    (p) => p.messageKey,
  );
  const current = await loc.selectLabels(db, mailbox.id, touched);
  for (const key of touched) {
    const copies = places.get(key) ?? [];
    if (copies.length === 0) {
      if (await q.removeMessage(db, mailbox.id, key)) run.counts.removed += 1;
      continue;
    }
    const there = copies.filter((c) => !c.missing);
    const before = current.get(key);
    // Nowhere to be seen this once: it keeps its labels until the next run decides.
    if (there.length === 0 || !before) continue;
    const labelIds = labelsOf(
      there.map((c) => ({ role: roles.get(c.folder) ?? null, seen: c.seen })),
    );
    if (labelIds.length === before.length && labelIds.every((l) => before.includes(l))) continue;
    if (await q.updateMessageLabels(db, mailbox.id, key, { labelIds, ...flagsOf(labelIds) })) {
      run.counts.updated += 1;
    }
  }
  // Last: a run cut short before this finds the same changes again.
  await loc.markLocations(db, mailbox.id, moved);
  await loc.deleteLocations(db, mailbox.id, changes.gone);
}
