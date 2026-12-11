import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PREVIEW_MARKER } from "../src/platform/preview/marker";
import { findPreviewLeaks } from "./assert-no-preview";

function fakeBuild(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "lift-build-"));
  for (const [file, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    writeFileSync(path.join(dir, file), content);
  }
  return dir;
}

describe("findPreviewLeaks", () => {
  it("passes a clean production build", () => {
    const dir = fakeBuild({
      "app-path-routes-manifest.json": JSON.stringify({ "/[locale]/page": "/[locale]" }),
      "server/app/page.js": "console.log('hello')",
    });
    expect(findPreviewLeaks(dir)).toEqual([]);
  });

  it("flags a ui-preview route in the route manifest", () => {
    const dir = fakeBuild({
      "app-path-routes-manifest.json": JSON.stringify({
        "/[locale]/ui-preview/page": "/[locale]/ui-preview",
      }),
    });
    expect(findPreviewLeaks(dir)).toEqual(["route manifest contains /[locale]/ui-preview"]);
  });

  it("flags any built file that carries the fixture marker", () => {
    const dir = fakeBuild({
      "app-path-routes-manifest.json": "{}",
      "static/chunks/abc.js": `var a="${PREVIEW_MARKER}";`,
    });
    expect(findPreviewLeaks(dir)).toEqual([
      `marker found in ${path.join("static", "chunks", "abc.js")}`,
    ]);
  });

  it("flags preview-only messages in the client bundle", () => {
    const dir = fakeBuild({
      "app-path-routes-manifest.json": "{}",
      "static/chunks/msg.js": `var m={roles:{devBadge:"PREVIEW"}};`,
    });
    expect(findPreviewLeaks(dir)).toEqual([
      `preview messages found in ${path.join("static", "chunks", "msg.js")}`,
    ]);
  });

  it("fails loudly when there is no build to check", () => {
    expect(() => findPreviewLeaks("/nonexistent-build-dir")).toThrow(/no build/i);
  });
});
