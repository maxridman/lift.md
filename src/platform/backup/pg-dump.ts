import { spawn } from "node:child_process";
import { join } from "node:path";
import { PassThrough, type Readable } from "node:stream";

/**
 * `pg_dump --format=custom` as a stream. The password goes in PGPASSWORD, not
 * on the command line (other processes can read argv). A failed dump fails the
 * stream with pg_dump's last error lines, so the backup never uploads a cut
 * file as if it were whole. `binDir` picks a client matching the server's
 * major version (the backup image has PostgreSQL 17's).
 */
export function pgDumpStream(databaseUrl: string, binDir?: string): Readable {
  const url = new URL(databaseUrl);
  const password = decodeURIComponent(url.password);
  url.password = "";
  const out = new PassThrough();
  const child = spawn(
    binDir ? join(binDir, "pg_dump") : "pg_dump",
    ["--format=custom", "--compress=6", "--dbname", url.toString()],
    { env: { ...process.env, PGPASSWORD: password }, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString("utf8")).slice(-2000);
  });
  child.stdout.pipe(out, { end: false });
  child.on("error", (error) => out.destroy(error));
  child.on("close", (code) => {
    if (code === 0) out.end();
    else
      out.destroy(
        new Error(
          `pg_dump failed (exit ${code}): ${stderr.trim().split("\n").slice(-3).join(" | ")}`,
        ),
      );
  });
  return out;
}
