import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** Which CI jobs a change needs (ADR-073): the real script and lists in a throwaway repository. */
let repo: string;

const git = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    cwd: repo,
    stdio: "pipe",
  });

const detect = (...args: string[]) =>
  Object.fromEntries(
    execFileSync("bash", [".github/scripts/detect-changes.sh", ...args], {
      cwd: repo,
      stdio: "pipe",
    })
      .toString()
      .trim()
      .split("\n")
      .map((line) => line.split("=")),
  ) as Record<string, string>;

/** What a pull request that changes these files needs. */
function pullRequest(...files: string[]) {
  for (const file of files) {
    mkdirSync(join(repo, dirname(file)), { recursive: true });
    writeFileSync(join(repo, file), "changed");
  }
  git("add", "-A");
  git("commit", "-qm", "change");
  return detect("pull_request", "main");
}

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), "detect-changes-"));
  cpSync(join(process.cwd(), ".github"), join(repo, ".github"), { recursive: true });
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "base");
  git("update-ref", "refs/remotes/origin/main", "HEAD");
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe("detect-changes", () => {
  it.each([
    "src/modules/billing/ui/review-screen.tsx",
    "src/ui/forms/field.tsx",
    "src/app/[locale]/(app)/billing/page.tsx",
    "src/modules/help/articles/parts.ts",
    "src/modules/help/ui/guide-player.tsx",
    "src/modules/secretary/ui/secretary-settings-screen.tsx",
    "src/app/[locale]/(app)/admin/secretary/page.tsx",
    "tests/fixtures/bank/fincombank-week.xml",
    "tests/factories/sales.ts",
    "tests/e2e/guides.spec.ts",
    ".github/workflows/guides.yml",
  ])("plays every guide when %s changes", (file) => {
    expect(pullRequest(file)).toMatchObject({ crm: "true", guides: "all" });
  });

  it.each([
    "src/modules/secretary/ui/call-dock.tsx",
    "src/modules/secretary/engine/persona.ts",
    "src/modules/assistant/service/answer.ts",
    "src/app/[locale]/(app)/secretary/actions.ts",
    "src/integrations/elevenlabs/voice-engine.ts",
    "src/worker/handlers/secretary.ts",
    "tests/e2e/support/ai-stand-in.ts",
  ])("runs only the assistant's part when %s changes", (file) => {
    // Every window change also edits its help article and the texts.
    expect(
      pullRequest(file, "src/modules/help/articles/secretary.ts", "messages/ro.json"),
    ).toMatchObject({ crm: "true", guides: "assistant" });
  });

  it("runs the assistant's part when only its help article changes", () => {
    expect(pullRequest("src/modules/help/articles/secretary.ts").guides).toBe("assistant");
  });

  it("plays every guide when the secretary and another window change together", () => {
    expect(
      pullRequest("src/modules/secretary/engine/persona.ts", "src/ui/forms/field.tsx").guides,
    ).toBe("all");
  });

  it.each([
    "messages/ro.json",
    "src/modules/billing/engine/vat.ts",
    "src/modules/billing/ui/review-screen.test.tsx",
    "src/worker/handlers/billing.ts",
  ])("leaves the guides to the night when only %s changes", (file) => {
    expect(pullRequest(file)).toMatchObject({ crm: "true", guides: "none" });
  });

  it("keeps auth e2e for sign-in changes and skips the CRM for docs", () => {
    expect(pullRequest("src/modules/identity/service/sign-in.ts").auth).toBe("true");
    git("update-ref", "refs/remotes/origin/main", "HEAD");
    expect(pullRequest("docs/TESTING.md")).toMatchObject({
      crm: "false",
      auth: "false",
      guides: "none",
    });
  });

  it("runs everything but the guides on main, and everything when the diff fails", () => {
    expect(detect("push")).toMatchObject({ crm: "true", auth: "true", guides: "none" });
    expect(detect("pull_request", "no-such-branch")).toMatchObject({
      crm: "true",
      auth: "true",
      guides: "all",
    });
  });
});
