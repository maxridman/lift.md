/**
 * Restore helper for docs/runbooks/restore.md. Uses the backup job's settings
 * (scripts/backup.ts): the off-site bucket, BACKUP_PREFIX and the key ring.
 *
 *   pnpm backup:fetch list                 sealed dumps, newest last
 *   pnpm backup:fetch dump <key> <file>    decrypt one dump to a file for pg_restore
 *   pnpm backup:fetch files                copy mirrored files back into the
 *                                          files bucket (S3_*), skipping existing ones
 *
 * Add `--from <folder>` to read a local copy of the off-site bucket (NAS or
 * PC, same folder layout) instead of R2; then no BACKUP_S3_* is needed.
 *
 * A dump is written to `<file>.part` and moved to `<file>` (which must not
 * exist yet) only once the whole file has
 * decrypted and its tag checked; a wrong key, a changed byte, a cut file or an
 * object moved from another key stops it and deletes the `.part` file.
 */
import { createWriteStream } from "node:fs";
import { link, rm } from "node:fs/promises";
import { PassThrough } from "node:stream";
import { pipeline } from "node:stream/promises";

import { fetchFromEnv } from "../src/composition/backup";
import { MIRROR_PREFIX, openStream, SEALED_SUFFIX } from "../src/platform/backup";

/** A file's key in the live bucket, from its mirror key; refuses odd names. */
function targetKey(mirrorObjectKey: string, root: string): string | null {
  if (!mirrorObjectKey.startsWith(root) || !mirrorObjectKey.endsWith(SEALED_SUFFIX)) return null;
  const target = mirrorObjectKey.slice(root.length, -SEALED_SUFFIX.length);
  if (!target || target.startsWith("/") || target.split("/").some((p) => p === ".." || p === "")) {
    return null;
  }
  return target;
}

/** Splits `--from <folder>` off the arguments. */
export function fromOption(args: readonly string[]): { from: string | undefined; rest: string[] } {
  const at = args.indexOf("--from");
  if (at === -1) return { from: undefined, rest: [...args] };
  const from = args[at + 1];
  if (!from || from.startsWith("--")) throw new Error("usage: --from <folder>");
  return { from, rest: [...args.slice(0, at), ...args.slice(at + 2)] };
}

async function main(args: string[]): Promise<void> {
  const { from, rest: positional } = fromOption(args);
  const wiring = fetchFromEnv(process.env, from);
  const [command, ...rest] = positional;

  if (command === "list") {
    const dumps = await wiring.offsite.list(`${wiring.prefix}/db/`);
    for (const dump of dumps.sort((a, b) => a.key.localeCompare(b.key))) console.log(dump.key);
    return;
  }

  if (command === "dump") {
    const [key, file] = rest;
    if (!key || !file) throw new Error("usage: backup:fetch dump <key> <file>");
    if (!key.startsWith(`${wiring.prefix}/db/`)) {
      throw new Error(`the key must start with ${wiring.prefix}/db/`);
    }
    const part = `${file}.part`;
    // wx: never overwrite an existing file; only a .part this run created is removed.
    const out = createWriteStream(part, { flags: "wx", mode: 0o600 });
    await new Promise<void>((resolve, reject) => {
      out.once("open", () => resolve());
      out.once("error", reject);
    });
    try {
      await pipeline(await wiring.offsite.get(key), openStream(wiring.keys, key), out);
      // link fails if <file> exists: an existing file is never replaced.
      await link(part, file);
    } finally {
      await rm(part, { force: true });
    }
    console.log(`decrypted ${key} to ${file}`);
    return;
  }

  if (command === "files") {
    const files = wiring.files;
    if (!files) throw new Error("set S3_ENDPOINT, S3_ACCESS_KEY and S3_SECRET_KEY");
    const root = `${wiring.prefix}/${MIRROR_PREFIX}`;
    const present = new Set((await files.list("")).map((o) => o.key));
    let copied = 0;
    for (const object of await wiring.offsite.list(root)) {
      const target = targetKey(object.key, root);
      if (!target) {
        console.warn(`skipped ${object.key}: not a mirrored file name`);
        continue;
      }
      if (present.has(target)) continue;
      const body = new PassThrough();
      const upload = files.put(target, body);
      const copy = (async () => {
        try {
          await pipeline(
            await wiring.offsite.get(object.key),
            openStream(wiring.keys, object.key),
            body,
          );
        } catch (error) {
          body.destroy(error as Error);
          throw error;
        }
      })();
      const [opened, stored] = await Promise.allSettled([copy, upload]);
      if (stored.status === "rejected") throw stored.reason;
      if (opened.status === "rejected") throw opened.reason;
      copied += 1;
    }
    console.log(`restored ${copied} files`);
    return;
  }

  throw new Error("usage: backup:fetch [--from <folder>] list | dump <key> <file> | files");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
