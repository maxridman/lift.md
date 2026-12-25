import { spawn } from "node:child_process";
import { join } from "node:path";
import { PassThrough, type Readable } from "node:stream";

/** Connection settings pg_dump may take from the environment; nothing else is passed on. */
const PASSED_ENV = [
  "PATH",
  "HOME",
  "LANG",
  "TZ",
  "PGSSLMODE",
  "PGSSLROOTCERT",
  "PGCONNECT_TIMEOUT",
];
/** Query parameters that would put a secret on the command line (visible in /proc). */
const SECRET_PARAMS = ["password", "sslpassword"];

/** Rows never kept in a dump: voice recordings that live an hour or a day (ADR-105). */
const LEFT_OUT = ["--exclude-table-data=assistant.audio"];

/**
 * `pg_dump --format=custom` as a stream. The password goes in PGPASSWORD, not
 * on the command line, and the child gets only connection settings, never the
 * backup or bucket secrets. A failed dump fails the stream with pg_dump's last
 * error lines, so the backup never uploads a cut file as if it were whole; a
 * stream closed early (the upload failed) kills pg_dump. `binDir` picks a
 * client matching the server's major version (the backup image has 17's).
 */
export function pgDumpStream(databaseUrl: string, binDir?: string): Readable {
  const url = new URL(databaseUrl);
  for (const name of SECRET_PARAMS) {
    if (url.searchParams.has(name)) throw new Error(`put the ${name} in the URL's user part`);
  }
  const password = decodeURIComponent(url.password);
  url.password = "";
  const env: Record<string, string> = { PGPASSWORD: password };
  for (const name of PASSED_ENV) {
    const value = process.env[name];
    if (value) env[name] = value;
  }

  const out = new PassThrough();
  const child = spawn(
    binDir ? join(binDir, "pg_dump") : "pg_dump",
    ["--format=custom", "--compress=6", ...LEFT_OUT, "--dbname", url.toString()],
    // Only the variables above; the project types ProcessEnv with a required NODE_ENV.
    { env: env as unknown as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (chunk: Buffer) => {
    stderr = (stderr + chunk.toString("utf8")).slice(-2000);
  });
  child.stdout.pipe(out, { end: false });
  child.on("error", (error) => out.destroy(error));
  child.on("close", (code, signal) => {
    if (code === 0) out.end();
    else {
      const reason = code === null ? `signal ${signal}` : `exit ${code}`;
      const tail = stderr.trim().split("\n").slice(-3).join(" | ");
      out.destroy(new Error(`pg_dump failed (${reason}): ${tail}`));
    }
  });
  out.on("close", () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  });
  return out;
}
