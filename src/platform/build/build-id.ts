import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads the id of a Next build from `<dir>/.next/BUILD_ID`. `next build` writes
 * a new one each time, so each deploy has its own. Null when the file is
 * missing or empty.
 */
export function readBuildId(dir: string): string | null {
  try {
    return readFileSync(join(dir, ".next", "BUILD_ID"), "utf8").trim() || null;
  } catch {
    return null;
  }
}

let cached: string | null | undefined;

/**
 * The running server's build id, read once. Pages hand it to the browser and
 * `/api/v1/version` returns it, so an open page can tell that the server now
 * runs a newer version (`NewVersionNotice` in `@/ui`). Null turns the notice off.
 */
export function currentBuildId(): string | null {
  cached ??= readBuildId(process.cwd());
  return cached;
}
