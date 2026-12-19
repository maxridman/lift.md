/**
 * The off-site archive as the Backups page shows it (ADR-096): sealed
 * database dumps written by the nightly backup job (src/platform/backup/run.ts)
 * under `<prefix>/db/<date>/lift-<date>-<time>.dump.sealed`. Pure: no I/O.
 */
export interface ArchivedObject {
  key: string;
  size: number;
  lastModified: Date;
}

export interface DumpEntry {
  key: string;
  /** The UTC day the dump was taken, `YYYY-MM-DD`. */
  date: string;
  size: number;
  takenAt: Date;
}

export interface BackupStatus {
  /** Newest first. */
  dumps: DumpEntry[];
  lastAt: Date | null;
  /** No dump in the last 26 hours: last night's run failed or did not start. */
  stale: boolean;
}

/** A nightly run plus two hours of slack. */
export const STALE_AFTER_MS = 26 * 3_600_000;

const DUMP = /^db\/(\d{4}-\d{2}-\d{2})\/lift-\d{4}-\d{2}-\d{2}-\d{6}\.dump\.sealed$/;

/** Only a dump of this environment, named exactly as the job names it. */
export function isDumpKey(key: string, prefix: string): boolean {
  return dumpDate(key, prefix) !== null;
}

/** The dump's UTC day (`YYYY-MM-DD`), or null when the key is not a dump of this prefix. */
export function dumpDate(key: string, prefix: string): string | null {
  if (!key.startsWith(`${prefix}/`)) return null;
  return DUMP.exec(key.slice(prefix.length + 1))?.[1] ?? null;
}

export function backupStatus(
  objects: readonly ArchivedObject[],
  prefix: string,
  now: Date,
): BackupStatus {
  const dumps = objects
    .flatMap((o) => {
      const date = dumpDate(o.key, prefix);
      return date ? [{ key: o.key, date, size: o.size, takenAt: o.lastModified }] : [];
    })
    .sort((a, b) => b.takenAt.getTime() - a.takenAt.getTime());
  const lastAt = dumps[0]?.takenAt ?? null;
  const stale = !lastAt || now.getTime() - lastAt.getTime() > STALE_AFTER_MS;
  return { dumps, lastAt, stale };
}
