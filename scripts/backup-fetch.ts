/**
 * Restore helper for docs/runbooks/restore.md. Uses the backup job's settings
 * (scripts/backup.ts): the off-site bucket, BACKUP_PREFIX and the key ring.
 *
 *   pnpm backup:fetch list                 sealed dumps, newest last
 *   pnpm backup:fetch dump <key> <file>    decrypt one dump to a file for pg_restore
 *   pnpm backup:fetch files                copy mirrored files back into the
 *                                          files bucket (S3_*), skipping existing ones
 *
 * A dump is checked as it is decrypted; a wrong key, a changed byte or a cut
 * file stops it, and the half-written output file is deleted.
 */
import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import { PassThrough } from "node:stream";
import { pipeline } from "node:stream/promises";

import { backupFromEnv, parseBackupEnv } from "../src/composition/backup";
import { MIRROR_PREFIX, openStream } from "../src/platform/backup";

const SEALED_SUFFIX = ".sealed";

async function main(args: string[]): Promise<void> {
  const wiring = backupFromEnv(parseBackupEnv(process.env));
  const [command, ...rest] = args;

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
    try {
      await pipeline(
        await wiring.offsite.get(key),
        openStream(wiring.keys),
        createWriteStream(file, { flags: "wx", mode: 0o600 }),
      );
    } catch (error) {
      await rm(file, { force: true });
      throw error;
    }
    console.log(`decrypted ${key} to ${file}`);
    return;
  }

  if (command === "files") {
    if (!wiring.files) throw new Error("set S3_ENDPOINT, S3_ACCESS_KEY and S3_SECRET_KEY");
    const root = `${wiring.prefix}/${MIRROR_PREFIX}`;
    const present = new Set((await wiring.files.list("")).map((o) => o.key));
    let copied = 0;
    for (const object of await wiring.offsite.list(root)) {
      if (!object.key.endsWith(SEALED_SUFFIX)) continue;
      const target = object.key.slice(root.length, -SEALED_SUFFIX.length);
      if (present.has(target)) continue;
      const body = new PassThrough();
      await Promise.all([
        pipeline(await wiring.offsite.get(object.key), openStream(wiring.keys), body),
        wiring.files.put(target, body),
      ]);
      copied += 1;
    }
    console.log(`restored ${copied} files`);
    return;
  }

  throw new Error("usage: backup:fetch list | dump <key> <file> | files");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
