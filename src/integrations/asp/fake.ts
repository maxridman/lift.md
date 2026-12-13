import { copyFileSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";

import type { RegisterFileInfo, RegisterSource } from "./types";

/** Fake RegisterSource: serves a local file as the "newest" register file. */
export function createFakeRegisterSource(initial: {
  path: string;
  info?: Partial<RegisterFileInfo>;
}): RegisterSource & {
  serve(path: string, info?: Partial<RegisterFileInfo>): void;
  downloads: number;
} {
  let current = initial;
  const source = {
    downloads: 0,
    serve(path: string, info: Partial<RegisterFileInfo> = {}) {
      current = { path, info };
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
    async download(_info: RegisterFileInfo, toPath: string) {
      source.downloads += 1;
      copyFileSync(current.path, toPath);
      const bytes = readFileSync(toPath);
      return { sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length };
    },
  };
  return source;
}
