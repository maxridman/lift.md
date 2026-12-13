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
 * Streams `open()` through the seal into `put`, waiting for both sides to
 * settle before reporting the first error, so an aborted multipart upload is
 * finished before the caller exits. The seal is built first: nothing (such as
 * a pg_dump child) is started if it fails.
 */
async function sealedCopy(
  deps: BackupDeps,
  target: string,
  open: () => Readable | Promise<Readable>,
): Promise<void> {
  const seal = sealStream(deps.keys, deps.keyVersion, target);
  const body = new PassThrough();
  const upload = deps.offsite.put(target, body);
  const copy = (async () => {
    try {
      await pipeline(await open(), seal, body);
    } catch (error) {
      body.destroy(error as Error);
      throw error;
    }
  })();
  const [copied, uploaded] = await Promise.allSettled([copy, upload]);
  // A failed dump reaches the upload as the same error; a failed upload shows
  // on the copy side only as a premature close, so the upload's error wins.
  if (uploaded.status === "rejected") throw uploaded.reason;
  if (copied.status === "rejected") throw copied.reason;
}

/**
 * The nightly off-site backup (Phase 5 plan scope 5, docs/runbooks/restore.md):
 * 1. pg_dump, sealed, to `<prefix>/db/<date>/lift-<date>-<time>.dump.sealed`;
 * 2. the files bucket mirrored, each object sealed, under `<prefix>/files/`;
 * 3. old dumps deleted (30 daily, 12 monthly). Mirrored files are never deleted.
 * Each sealed object is bound to its own key (authenticated data). A failed
 * dump throws before anything is pruned. A file that fails to copy is retried
 * the next night; the run still prunes, then throws, so the caller reports it
 * and pings no success heartbeat.
 */
export async function runBackup(deps: BackupDeps): Promise<BackupResult> {
  const date = deps.now.toISOString().slice(0, 10);
  const time = deps.now.toISOString().slice(11, 19).replaceAll(":", "");
  const dumpKey = `${deps.prefix}/db/${date}/lift-${date}-${time}.dump.sealed`;

  await sealedCopy(deps, dumpKey, () => deps.dumpDatabase());
  deps.log.info({ key: dumpKey }, "database dump uploaded");

  let filesCopied = 0;
  const failed: string[] = [];
  let firstError: unknown;
  if (deps.files) {
    const files = deps.files;
    const mirrorRoot = `${deps.prefix}/`;
    const mirrored = (await deps.offsite.list(`${mirrorRoot}${MIRROR_PREFIX}`)).map((o) => ({
      ...o,
      key: o.key.slice(mirrorRoot.length),
    }));
    for (const copy of mirrorPlan(await files.list(""), mirrored)) {
      try {
        await sealedCopy(deps, `${mirrorRoot}${copy.target}`, () => files.get(copy.source));
        filesCopied += 1;
      } catch (error) {
        failed.push(copy.source);
        firstError ??= error;
      }
    }
    deps.log.info({ filesCopied, filesFailed: failed.length }, "files mirrored");
  }

  const dumps = (await deps.offsite.list(`${deps.prefix}/db/`)).flatMap((o) => {
    const match = DUMP_NAME.exec(o.key);
    return match ? [{ key: o.key, date: match[1]! }] : [];
  });
  let dumpsDeleted = 0;
  for (const key of dumpsToDelete(dumps)) {
    await deps.offsite.remove(key);
    dumpsDeleted += 1;
  }
  deps.log.info({ dumpsDeleted }, "old dumps removed");

  if (failed.length > 0) {
    const sample = failed.slice(0, 5).join(", ");
    throw new Error(`${failed.length} file(s) not mirrored (${sample}): ${String(firstError)}`, {
      cause: firstError,
    });
  }
  return { dumpKey, filesCopied, dumpsDeleted };
}
