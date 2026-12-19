import { z } from "zod";

import { createS3BlobStore } from "@/integrations/s3/blob-store";
import { type BackupKeys, type BlobStore, createDirBlobStore } from "@/platform/backup";
import { parseMasterKeys } from "@/platform/crypto";

/**
 * Settings of the nightly backup job (docs/DEPLOYMENT.md section 7). Separate
 * from serverEnv: the backup cron needs no auth, mail or e-Factura settings.
 * The off-site bucket (Cloudflare R2) has its own keys, so a leaked app key
 * can neither read nor delete the backups. The backup's own key can delete
 * (retention needs it); the bucket lock rule in DEPLOYMENT.md section 7 keeps
 * the newest 30 days of dumps and every mirrored file from being deleted early.
 */
/** https, except to this machine or a service name on a private network (tests, local RustFS). */
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|[a-z0-9-]+)$/;
const endpoint = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOST.test(url.hostname));
  }, "must be https (http only to localhost or an internal service name)");

const backupEnvSchema = z
  .object({
    BACKUP_DATABASE_URL: z.string().url().optional(),
    DATABASE_MIGRATE_URL: z.string().url().optional(),
    DATABASE_URL: z.string().url().optional(),
    BACKUP_S3_ENDPOINT: endpoint,
    BACKUP_S3_REGION: z.string().min(1).max(40).default("auto"),
    BACKUP_S3_BUCKET: z.string().min(3).max(63),
    BACKUP_S3_ACCESS_KEY: z.string().min(3),
    BACKUP_S3_SECRET_KEY: z.string().min(8),
    /** `<version>:<base64 32-byte key>[,...]`; the highest version seals. */
    BACKUP_ENCRYPTION_KEY: z.string().min(10),
    /** Environment name, e.g. `production`: one off-site bucket can hold several. */
    BACKUP_PREFIX: z
      .string()
      .regex(/^[a-z][a-z0-9-]{1,30}$/, "lower-case letters, digits and dashes"),
    /** Better Stack heartbeat; `/fail` is appended on failure. */
    BACKUP_HEARTBEAT_URL: endpoint.optional(),
    /** Directory of the pg_dump matching the server's major version. */
    BACKUP_PG_BIN: z.string().min(1).optional(),
    /** The live files bucket to mirror (the app's own settings). */
    S3_ENDPOINT: endpoint.optional(),
    S3_REGION: z.string().min(1).max(40).default("us-east-1"),
    S3_BUCKET: z.string().min(3).default("lift-files"),
    S3_ACCESS_KEY: z.string().optional(),
    S3_SECRET_KEY: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (!env.BACKUP_DATABASE_URL && !env.DATABASE_MIGRATE_URL && !env.DATABASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["BACKUP_DATABASE_URL"],
        message: "set BACKUP_DATABASE_URL (or DATABASE_MIGRATE_URL)",
      });
    }
    try {
      parseMasterKeys(env.BACKUP_ENCRYPTION_KEY);
    } catch {
      // The parser's message could quote part of the key: name the variable only.
      ctx.addIssue({
        code: "custom",
        path: ["BACKUP_ENCRYPTION_KEY"],
        message: "must be <version>:<base64 32-byte key>, comma separated",
      });
    }
  });

export type BackupEnv = z.infer<typeof backupEnvSchema>;

/** Parses the backup settings; errors name the variable, never its value. */
export function parseBackupEnv(source: Record<string, string | undefined>): BackupEnv {
  // An empty variable (as in .env.example) counts as unset.
  const set = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const result = backupEnvSchema.safeParse(set);
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`invalid backup settings: ${problems.join("; ")}`);
  }
  return result.data;
}

export interface BackupWiring {
  databaseUrl: string;
  pgBin: string | undefined;
  keys: BackupKeys;
  keyVersion: number;
  prefix: string;
  offsite: BlobStore;
  files: BlobStore | null;
  heartbeatUrl: string | undefined;
}

export function backupFromEnv(env: BackupEnv): BackupWiring {
  const databaseUrl = env.BACKUP_DATABASE_URL ?? env.DATABASE_MIGRATE_URL ?? env.DATABASE_URL;
  if (!databaseUrl) throw new Error("invalid backup settings: BACKUP_DATABASE_URL is not set");
  const keys = parseMasterKeys(env.BACKUP_ENCRYPTION_KEY);
  const files =
    env.S3_ENDPOINT && env.S3_ACCESS_KEY && env.S3_SECRET_KEY
      ? createS3BlobStore({
          endpoint: env.S3_ENDPOINT,
          region: env.S3_REGION,
          bucket: env.S3_BUCKET,
          accessKeyId: env.S3_ACCESS_KEY,
          secretAccessKey: env.S3_SECRET_KEY,
        })
      : null;
  return {
    databaseUrl,
    pgBin: env.BACKUP_PG_BIN,
    keys,
    keyVersion: Math.max(...keys.keys()),
    prefix: env.BACKUP_PREFIX,
    offsite: createS3BlobStore({
      endpoint: env.BACKUP_S3_ENDPOINT,
      region: env.BACKUP_S3_REGION,
      bucket: env.BACKUP_S3_BUCKET,
      accessKeyId: env.BACKUP_S3_ACCESS_KEY,
      secretAccessKey: env.BACKUP_S3_SECRET_KEY,
    }),
    files,
    heartbeatUrl: env.BACKUP_HEARTBEAT_URL,
  };
}

export interface FetchWiring {
  keys: BackupKeys;
  prefix: string;
  offsite: BlobStore;
  files: BlobStore | null;
}

/**
 * Settings of `backup:fetch`. With `from` (a local copy of the off-site
 * bucket on a NAS or PC) it needs only the key ring, BACKUP_PREFIX and, for
 * `files`, the live bucket: no R2 access and no database settings.
 */
export function fetchFromEnv(
  source: Record<string, string | undefined>,
  from: string | undefined,
): FetchWiring {
  if (!from) {
    const wiring = backupFromEnv(parseBackupEnv(source));
    return {
      keys: wiring.keys,
      prefix: wiring.prefix,
      offsite: wiring.offsite,
      files: wiring.files,
    };
  }
  // Placeholders stand in for the R2 and database settings the local copy does not use.
  const env = parseBackupEnv({
    BACKUP_DATABASE_URL: "postgres://unused@localhost/unused",
    BACKUP_S3_ENDPOINT: "http://localhost",
    BACKUP_S3_BUCKET: "unused",
    BACKUP_S3_ACCESS_KEY: "unused",
    BACKUP_S3_SECRET_KEY: "unused-secret",
    ...Object.fromEntries(
      Object.entries(source).filter(([name]) => !name.startsWith("BACKUP_S3_")),
    ),
  });
  const wiring = backupFromEnv(env);
  return {
    keys: wiring.keys,
    prefix: wiring.prefix,
    offsite: createDirBlobStore(from),
    files: wiring.files,
  };
}
