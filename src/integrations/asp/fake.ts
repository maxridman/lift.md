import { copyFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import type { RegisterFileInfo, RegisterSource } from "./types";

/** Fake RegisterSource: serves a local file as the "newest" register file. */
export function createFakeRegisterSource(initial: {
  path: string;
  info?: Partial<RegisterFileInfo>;
}): RegisterSource & {
  serve(path: string, info?: Partial<RegisterFileInfo>): void;
  /** The next downloads fail with this message (null: they work again). */
  failDownloads(message: string | null): void;
  downloads: number;
} {
  let current: { path: string; info?: Partial<RegisterFileInfo>; fail?: string | null } = initial;
  const source = {
    downloads: 0,
    serve(path: string, info: Partial<RegisterFileInfo> = {}) {
      current = { path, info };
    },
    failDownloads(message: string | null) {
      current = { ...current, fail: message };
    },
    async latest(): Promise<RegisterFileInfo> {
      return {
        url: `https://www.asp.gov.md/files/${current.path.split("/").pop()}`,
        etag: null,
        lastModified: null,
        contentLength: readFileSync(current.path).length,
        ...current.info,
      };
    },
    async download(_info: RegisterFileInfo, toPath: string, onBytes?: (bytes: number) => void) {
      source.downloads += 1;
      if (current.fail) throw new Error(current.fail);
      copyFileSync(current.path, toPath);
      const bytes = readFileSync(toPath);
      onBytes?.(bytes.length);
      return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
    },
  };
  return source;
}
