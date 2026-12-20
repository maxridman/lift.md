import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { readBuildId } from "./build-id";

function appDir(buildId?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "build-id-"));
  if (buildId !== undefined) {
    mkdirSync(join(dir, ".next"));
    writeFileSync(join(dir, ".next", "BUILD_ID"), buildId);
  }
  return dir;
}

describe("readBuildId", () => {
  it("returns the build id Next wrote, without the trailing newline", () => {
    expect(readBuildId(appDir("aBc123_x\n"))).toBe("aBc123_x");
  });

  it("returns null when there is no build", () => {
    expect(readBuildId(appDir())).toBeNull();
  });

  it("returns null for an empty file", () => {
    expect(readBuildId(appDir("  \n"))).toBeNull();
  });
});
