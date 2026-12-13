import { PassThrough, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { type ListedObject, MIRROR_PREFIX, mirrorPlan } from "./mirror";
import { dumpsToDelete } from "./retention";
import { type BackupKeys, sealStream } from "./sealed-stream";

/** What the backup needs from an object store (an S3 bucket, or memory in tests). */
export interface BlobStore {
  list(prefix: string): Promise<ListedObject[]>;
  get(key: string): Promise<Readable>;
  put(key: string, body: Readable): Promise<void>;
  remove(key: string): Promise<void>;
}

export interface BackupLog {
  info(fields: object, message: string): void;
}

export interface BackupDeps {
  /** A custom-format pg_dump stream (`pg_dump -Fc`); it must fail the stream when the dump fails. */
  dumpDatabase(): Readable;
  /** The live files bucket; null skips the mirror (no bucket in this environment). */
  files: BlobStore | null;
  offsite: BlobStore;
  keys: BackupKeys;
  keyVersion: number;
  /** Separates environments in one off-site bucket, e.g. `production`. */
  prefix: string;
  now: Date;
  log: BackupLog;
}

export interface BackupResult {
  dumpKey: string;
  filesCopied: number;
  dumpsDeleted: number;
}

const DUMP_NAME = /\/db\/(\d{4}-\d{2}-\d{2})\/[^/]+\.dump\.sealed$/;

/**
 * The nightly off-site backup (Phase 5 plan scope 5, docs/runbooks/restore.md):
 * 1. pg_dump, sealed, to `<prefix>/db/<date>/lift-<time>.dump.sealed`;
 * 2. the files bucket mirrored, each object sealed, under `<prefix>/files/`;
 * 3. old dumps deleted (30 daily, 12 monthly). Mirrored files are never deleted.
 * Any failure throws, so the caller reports it and pings no success heartbeat.
 */
export async function runBackup(deps: BackupDeps): Promise<BackupResult> {
  const date = deps.now.toISOString().slice(0, 10);
  const time = deps.now.toISOString().slice(11, 19).replaceAll(":", "");
  const dumpKey = `${deps.prefix}/db/${date}/lift-${date}-${time}.dump.sealed`;

  const sealed = new PassThrough();
  await Promise.all([
    pipeline(deps.dumpDatabase(), sealStream(deps.keys, deps.keyVersion), sealed),
    deps.offsite.put(dumpKey, sealed),
  ]);
  deps.log.info({ key: dumpKey }, "database dump uploaded");

  let filesCopied = 0;
  if (deps.files) {
    const mirrorRoot = `${deps.prefix}/`;
    const mirrored = (await deps.offsite.list(`${mirrorRoot}${MIRROR_PREFIX}`)).map((o) => ({
      ...o,
      key: o.key.slice(mirrorRoot.length),
    }));
    for (const copy of mirrorPlan(await deps.files.list(""), mirrored)) {
      const body = new PassThrough();
      await Promise.all([
        pipeline(await deps.files.get(copy.source), sealStream(deps.keys, deps.keyVersion), body),
        deps.offsite.put(`${mirrorRoot}${copy.target}`, body),
      ]);
      filesCopied += 1;
    }
    deps.log.info({ filesCopied }, "files mirrored");
  }

  const dumps = (await deps.offsite.list(`${deps.prefix}/db/`)).flatMap((o) => {
    const match = DUMP_NAME.exec(o.key);
    return match ? [{ key: o.key, date: match[1]! }] : [];
  });
  const old = new Set(dumpsToDelete(dumps.map((d) => d.date)));
  let dumpsDeleted = 0;
  for (const dump of dumps) {
    if (!old.has(dump.date)) continue;
    await deps.offsite.remove(dump.key);
    dumpsDeleted += 1;
  }
  deps.log.info({ dumpsDeleted }, "old dumps removed");
  return { dumpKey, filesCopied, dumpsDeleted };
}
