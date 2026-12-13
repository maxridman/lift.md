/**
 * Nightly off-site backup (the Railway `backup` cron service, docs/DEPLOYMENT.md
 * section 7; restore steps in docs/runbooks/restore.md).
 *
 * pg_dump of the whole database, sealed with BACKUP_ENCRYPTION_KEY, uploaded to
 * the off-site bucket; the files bucket mirrored there, each file sealed; old
 * dumps pruned (30 daily, 12 monthly). On success it pings the Better Stack
 * heartbeat; on failure it pings `<heartbeat>/fail` and exits 1, so a missed or
 * failed night raises an alert either way.
 */
import { backupFromEnv, parseBackupEnv } from "../src/composition/backup";
import { pgDumpStream, runBackup } from "../src/platform/backup";
import { logger as getLogger } from "../src/platform/logger";

const logger = getLogger();

async function ping(url: string | undefined): Promise<void> {
  if (!url) return;
  try {
    await fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch (error) {
    // The URL is a secret token: log the error's kind only.
    logger.warn(
      { error: error instanceof Error ? error.name : "unknown" },
      "backup heartbeat ping failed",
    );
  }
}

async function main(): Promise<number> {
  const wiring = backupFromEnv(parseBackupEnv(process.env));
  const log = logger.child({ job: "backup", prefix: wiring.prefix });
  try {
    const result = await runBackup({
      dumpDatabase: () => pgDumpStream(wiring.databaseUrl, wiring.pgBin),
      files: wiring.files,
      offsite: wiring.offsite,
      keys: wiring.keys,
      keyVersion: wiring.keyVersion,
      prefix: wiring.prefix,
      now: new Date(),
      log,
    });
    log.info(result, "backup finished");
    await ping(wiring.heartbeatUrl);
    return 0;
  } catch (error) {
    log.error({ err: error }, "backup failed");
    await ping(wiring.heartbeatUrl && `${wiring.heartbeatUrl.replace(/\/$/, "")}/fail`);
    return 1;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      // Settings errors land here: they name variables, never values.
      logger.error({ err: error }, "backup could not start");
      process.exit(1);
    },
  );
}
