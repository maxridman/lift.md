/**
 * Copies the web workers of MapLibre into public/map/ (ADR-071) and of pdf.js
 * into public/pdf/ (ADR-078), where the map components (`setWorkerUrl`) and
 * PdfFrame (`GlobalWorkerOptions.workerSrc`) load them from, so the CSP can
 * allow workers from our own origin only. Runs before `next dev` and
 * `next build`; the copies are not committed (.gitignore).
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

const pdfSource = join(
  dirname(require.resolve("pdfjs-dist/package.json")),
  "build",
  "pdf.worker.min.mjs",
);
const pdfTarget = join(process.cwd(), "public", "pdf", "pdf.worker.min.mjs");

for (const [from, to] of [
  [source, target],
  [pdfSource, pdfTarget],
] as const) {
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}
