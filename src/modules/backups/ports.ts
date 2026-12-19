import type { ArchivedObject } from "./engine/dumps";

/**
 * The off-site backup archive (Cloudflare R2, ADR-096), read-only: the app
 * holds a token that can list and read, never write or delete. Wired in
 * src/composition; null when the environment has no archive settings.
 */
export interface BackupArchive {
  /** The environment's folder in the archive, BACKUP_PREFIX (e.g. `production`). */
  readonly prefix: string;
  /** Every object under `<prefix>/db/`. */
  listDumps(): Promise<ArchivedObject[]>;
  /** A short-lived presigned GET for one object, served as an attachment. */
  downloadUrl(key: string): Promise<string>;
}
