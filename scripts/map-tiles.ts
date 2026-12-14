/**
 * Puts the self-hosted map of Moldova into the bucket (ADR-071 phase 6):
 *   pnpm map:tiles moldova.pmtiles --sha256 <hex from moldova.pmtiles.sha256>
 *     [--key map/moldova-20261214.pmtiles]
 * The file comes from the "map tiles" GitHub workflow (prerelease
 * "map-tiles"). The script checks the file matches the sha256 published
 * beside it, that it is a PMTiles v3 archive under 250 MB,
 * uploads it under a new key and prints the MAP_TILES_KEY to set; the old
 * file stays until the new one is live, so switching back is one variable.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";

import { storageFromEnv } from "../src/composition";
import { parseServerEnv } from "../src/platform/env/env";

const MAX_BYTES = 250 * 1024 * 1024;

export function checkPmtiles(bytes: Uint8Array): string | null {
  if (bytes.byteLength > MAX_BYTES) return "file is over 250 MB";
  if (bytes.byteLength < 127) return "file is too small to be a PMTiles archive";
  if (Buffer.from(bytes.subarray(0, 7)).toString("latin1") !== "PMTiles") {
    return "not a PMTiles archive";
  }
  if (bytes[7] !== 3) return `PMTiles version ${bytes[7]} is not supported (need 3)`;
  return null;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    options: { key: { type: "string" }, sha256: { type: "string" } },
    allowPositionals: true,
  });
  const file = positionals[0];
  if (!file || !values.sha256) {
    throw new Error(
      "usage: pnpm map:tiles <file.pmtiles> --sha256 <hex> [--key map/<name>.pmtiles]",
    );
  }
  const bytes = new Uint8Array(await readFile(file));
  const digest = createHash("sha256").update(bytes).digest("hex");
  if (digest !== values.sha256.trim().toLowerCase()) {
    throw new Error("sha256 does not match the published file");
  }
  const problem = checkPmtiles(bytes);
  if (problem) throw new Error(problem);
  const day = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const key = values.key ?? `map/moldova-${day}.pmtiles`;
  if (!/^(?!.*\.\.)\w[\w./-]{0,199}\.pmtiles$/.test(key)) throw new Error("bad --key");
  const storage = storageFromEnv(parseServerEnv(process.env));
  try {
    await storage.put(key, bytes, "application/vnd.pmtiles");
  } finally {
    storage.close();
  }
  process.stdout.write(
    `Uploaded ${(bytes.byteLength / 1024 / 1024).toFixed(1)} MB.\nSet MAP_TILES_KEY=${key} on the web service.\n`,
  );
}

if (process.argv[1]?.endsWith("map-tiles.ts")) {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
}
