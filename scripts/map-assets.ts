/**
 * Copies MapLibre's web worker into public/map/ (ADR-071), where the map
 * components load it from (`setWorkerUrl`), so the CSP can allow workers from
 * our own origin only. Runs before `next dev` and `next build`; the copy is
 * not committed (.gitignore).
 */
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const source = join(
  dirname(require.resolve("maplibre-gl/package.json")),
  "dist",
  "maplibre-gl-worker.mjs",
);
const target = join(process.cwd(), "public", "map", "maplibre-gl-worker.mjs");

mkdirSync(dirname(target), { recursive: true });
copyFileSync(source, target);
