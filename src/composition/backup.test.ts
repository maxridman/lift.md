import { randomBytes } from "node:crypto";

import { backupFromEnv, fetchFromEnv, parseBackupEnv } from "./backup";

const key = (v: number) => `${v}:${randomBytes(32).toString("base64")}`;
const base = {
  DATABASE_MIGRATE_URL: "postgres://owner:pw@db:5432/lift",
  DATABASE_URL: "postgres://lift_app_login:pw@db:5432/lift",
  BACKUP_S3_ENDPOINT: "https://example.r2.cloudflarestorage.com",
  BACKUP_S3_BUCKET: "lift-backups",
  BACKUP_S3_ACCESS_KEY: "access-key",
  BACKUP_S3_SECRET_KEY: "secret-key-123",
  BACKUP_ENCRYPTION_KEY: key(1),
  BACKUP_PREFIX: "production",
};

describe("backup settings", () => {
  it("dumps as the owner, seals with the newest key and skips the mirror without a files bucket", () => {
    const wiring = backupFromEnv(
      parseBackupEnv({ ...base, BACKUP_ENCRYPTION_KEY: `${key(1)},${key(3)}` }),
    );
    expect(wiring.databaseUrl).toBe(base.DATABASE_MIGRATE_URL);
    expect(wiring.keyVersion).toBe(3);
    expect(wiring.files).toBeNull();
    expect(wiring.prefix).toBe("production");
    expect(wiring.heartbeatUrl).toBeUndefined();
  });

  it("treats an empty variable as unset", () => {
    const wiring = backupFromEnv(
      parseBackupEnv({ ...base, BACKUP_HEARTBEAT_URL: "", S3_ENDPOINT: "" }),
    );
    expect(wiring.heartbeatUrl).toBeUndefined();
    expect(wiring.files).toBeNull();
  });

  it("prefers BACKUP_DATABASE_URL and mirrors the files bucket when it is set", () => {
    const wiring = backupFromEnv(
      parseBackupEnv({
        ...base,
        BACKUP_DATABASE_URL: "postgres://backup:pw@db:5432/lift",
        S3_ENDPOINT: "http://bucket:9000",
        S3_ACCESS_KEY: "files",
        S3_SECRET_KEY: "files-secret",
      }),
    );
    expect(wiring.databaseUrl).toBe("postgres://backup:pw@db:5432/lift");
    expect(wiring.files).not.toBeNull();
  });

  it("names a bad key without printing it", () => {
    const bad = "1:c2hvcnQta2V5LXRoYXQtbGVha3M=";
    let message = "";
    try {
      parseBackupEnv({ ...base, BACKUP_ENCRYPTION_KEY: bad });
    } catch (error) {
      message = String(error);
    }
    expect(message).toMatch(/BACKUP_ENCRYPTION_KEY/);
    expect(message).not.toContain("c2hvcnQta2V5");
  });

  it("requires a database URL, the off-site bucket and a safe prefix", () => {
    const noDb = { ...base, DATABASE_MIGRATE_URL: undefined, DATABASE_URL: undefined };
    expect(() => parseBackupEnv(noDb)).toThrow(/BACKUP_DATABASE_URL/);
    expect(() => parseBackupEnv({ ...base, BACKUP_S3_BUCKET: undefined })).toThrow(
      /BACKUP_S3_BUCKET/,
    );
    expect(() => parseBackupEnv({ ...base, BACKUP_PREFIX: "../prod" })).toThrow(/BACKUP_PREFIX/);
  });

  it("refuses plain http to a public host", () => {
    expect(() =>
      parseBackupEnv({ ...base, BACKUP_S3_ENDPOINT: "http://example.r2.cloudflarestorage.com" }),
    ).toThrow(/BACKUP_S3_ENDPOINT/);
    expect(() =>
      parseBackupEnv({
        ...base,
        BACKUP_HEARTBEAT_URL: "http://uptime.example.com/api/v1/heartbeat/x",
      }),
    ).toThrow(/BACKUP_HEARTBEAT_URL/);
    expect(() => parseBackupEnv({ ...base, S3_ENDPOINT: "http://bucket:9000" })).not.toThrow();
  });

  it("restores from a local copy with only the key and prefix (backup:fetch --from)", async () => {
    const wiring = fetchFromEnv(
      {
        BACKUP_ENCRYPTION_KEY: key(2),
        BACKUP_PREFIX: "production",
        BACKUP_S3_ENDPOINT: "nonsense",
      },
      "/tmp/no-such-lift-copy",
    );
    expect(wiring.prefix).toBe("production");
    expect([...wiring.keys.keys()]).toEqual([2]);
    expect(wiring.files).toBeNull();
    expect(await wiring.offsite.list("production/db/")).toEqual([]);
    expect(() => fetchFromEnv({ BACKUP_PREFIX: "production" }, "/tmp/x")).toThrow(
      /BACKUP_ENCRYPTION_KEY/,
    );
  });
});
