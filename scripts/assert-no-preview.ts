/**
 * CI gate (ADR-030): a production build must contain no /ui-preview route and
 * no file carrying the preview fixture marker or preview-only messages. Run after `pnpm build`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { PREVIEW_MARKER } from "../src/platform/preview/marker";

/** A key that exists only in messages/preview/*.json. */
const PREVIEW_MESSAGE_SENTINEL = "devBadge";

const SCANNED = /\.(js|mjs|cjs|json|html|rsc|txt|body|map)$/;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "cache" ? [] : walk(full);
    return SCANNED.test(entry.name) ? [full] : [];
  });
}

export function findPreviewLeaks(buildDir: string): string[] {
  const manifestPath = path.join(buildDir, "app-path-routes-manifest.json");
  if (!existsSync(manifestPath)) throw new Error(`No build found in ${buildDir}`);

  const leaks: string[] = [];
  const routes = Object.values(JSON.parse(readFileSync(manifestPath, "utf8")) as object);
  for (const route of routes as string[]) {
    if (route.includes("ui-preview")) leaks.push(`route manifest contains ${route}`);
  }
  for (const file of walk(buildDir)) {
    if (file === manifestPath) continue;
    const text = readFileSync(file, "utf8");
    if (text.includes(PREVIEW_MARKER)) {
      leaks.push(`marker found in ${path.relative(buildDir, file)}`);
    }
    if (text.includes(PREVIEW_MESSAGE_SENTINEL)) {
      leaks.push(`preview messages found in ${path.relative(buildDir, file)}`);
    }
  }
  return leaks;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const buildDir = path.resolve(process.argv[2] ?? ".next");
  const leaks = findPreviewLeaks(buildDir);
  if (leaks.length) {
    console.error(`Preview code found in the production build:\n${leaks.join("\n")}`);
    process.exit(1);
  }
  console.log("assert-no-preview: production build contains no preview code");
}
