import { createReadStream } from "node:fs";
import { lstat, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";

import type { BlobStore } from "./run";

/**
 * A local copy of the off-site bucket (a NAS or PC folder that Cloud Sync or
 * rclone keeps in step with R2, docs/runbooks/restore.md), read with the same
 * key layout, so `backup:fetch --from <folder>` restores without R2. Read-only.
 * Symbolic links are skipped and refused: only real files inside the folder.
 */
export function createDirBlobStore(folder: string): BlobStore {
  const root = path.resolve(folder);
  /** `root/` once, so a root of `/` does not become `//`. */
  const inside = (p: string, base: string) =>
    p.startsWith(base.endsWith(path.sep) ? base : base + path.sep);

  function pathOf(key: string): string {
    const parts = key.split("/");
    if (!key || key.startsWith("/") || parts.some((p) => p === "" || p === "." || p === "..")) {
      throw new Error(`refused key ${JSON.stringify(key)}: not a plain object key`);
    }
    const full = path.join(root, ...parts);
    if (!inside(full, root)) throw new Error(`refused key ${JSON.stringify(key)}`);
    return full;
  }

  async function walk(
    dir: string,
    keyPrefix: string,
    out: { key: string; size: number; lastModified: Date }[],
  ) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    for (const entry of entries) {
      const key = `${keyPrefix}${entry.name}`;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, `${key}/`, out);
      else if (entry.isFile()) {
        const stat = await lstat(full);
        out.push({ key, size: stat.size, lastModified: stat.mtime });
      }
    }
  }

  return {
    async list(prefix) {
      const out: { key: string; size: number; lastModified: Date }[] = [];
      await walk(root, "", out);
      return out.filter((o) => o.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key));
    },
    async get(key): Promise<Readable> {
      const full = pathOf(key);
      const stat = await lstat(full);
      if (!stat.isFile()) throw new Error(`refused key ${JSON.stringify(key)}: not a regular file`);
      const real = await realpath(full);
      if (!inside(real, await realpath(root))) {
        throw new Error(`refused key ${JSON.stringify(key)}: outside the folder`);
      }
      return createReadStream(real);
    },
    async put() {
      throw new Error("the local backup copy is read-only");
    },
    async remove() {
      throw new Error("the local backup copy is read-only");
    },
  };
}
