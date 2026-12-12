import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * "No drift between Drizzle and SQL" (M1 plan, phase 1): generating from the
 * schema files against a copy of drizzle/ must produce no new migration.
 * A failure means someone changed a schema.ts without running
 * `pnpm db:generate`, or edited a generated migration by hand.
 */
const root = path.resolve(import.meta.dirname, "..");

describe("drizzle schema and migrations", () => {
  it("are in sync (drizzle-kit generate finds nothing to do)", () => {
    const work = mkdtempSync(path.join(tmpdir(), "lift-drift-"));
    try {
      const out = path.join(work, "drizzle");
      cpSync(path.join(root, "drizzle"), out, { recursive: true });
      const before = readdirSync(out).sort();
      const config = path.join(work, "drizzle.config.mjs");
      writeFileSync(
        config,
        `export default ${JSON.stringify({
          dialect: "postgresql",
          // drizzle-kit resolves these against its working directory (root).
          out: path.relative(root, out),
          schema: ["./src/modules/*/db/schema.ts", "./src/platform/db/schema.ts"],
        })};\n`,
      );
      const run = spawnSync(
        path.join(root, "node_modules/.bin/drizzle-kit"),
        ["generate", "--config", config, "--name", "drift_check"],
        { cwd: root, encoding: "utf8" },
      );
      expect(run.status, run.stderr).toBe(0);
      expect(readdirSync(out).sort()).toEqual(before);
      expect(`${run.stdout}${run.stderr}`).toContain("No schema changes");
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  }, 60_000);
});
