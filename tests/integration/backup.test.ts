import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { buffer } from "node:stream/consumers";

import { createS3BlobStore } from "../../src/integrations/s3/blob-store";
import { type BlobStore, openStream, pgDumpStream, runBackup } from "../../src/platform/backup";
import { Client } from "pg";

import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Phase 5 off-site backups (docs/runbooks/restore.md): a real pg_dump of a
 * migrated database goes through the job, sealed, into a store; decrypting it
 * gives a dump pg_restore accepts. BACKUP_PG_BIN picks a pg_dump matching the
 * server (CI installs PostgreSQL 17's client).
 */
function memoryStore(): BlobStore & { objects: Map<string, { body: Buffer; at: Date }> } {
  const objects = new Map<string, { body: Buffer; at: Date }>();
  return {
    objects,
    async list(prefix) {
      return [...objects]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, o]) => ({ key, lastModified: o.at }));
    },
    async get(key) {
      const o = objects.get(key);
      if (!o) throw new Error(`missing ${key}`);
      return Readable.from([o.body]);
    },
    async put(key, body) {
      objects.set(key, { body: await buffer(body), at: new Date() });
    },
    async remove(key) {
      objects.delete(key);
    },
  };
}

const keys = new Map([[1, randomBytes(32)]]);
const pgBin = process.env.BACKUP_PG_BIN;
const silent = { info: () => undefined };
const open = async (sealed: Buffer, key: string) =>
  buffer(Readable.from([sealed]).pipe(openStream(keys, key)));

describeWithDb("off-site backup job", () => {
  let database: TempDatabase;
  let dir: string;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    dir = mkdtempSync(join(tmpdir(), "lift-backup-"));
  });

  afterAll(async () => {
    await database?.drop();
    rmSync(dir, { recursive: true, force: true });
  });

  it("dumps the database sealed, and the decrypted dump is one pg_restore reads", async () => {
    const offsite = memoryStore();
    const files = memoryStore();
    await files.put("documents/2026/12/a", Readable.from([Buffer.from("act ✓")]));

    const result = await runBackup({
      dumpDatabase: () => pgDumpStream(database.url, pgBin),
      files,
      offsite,
      keys,
      keyVersion: 1,
      prefix: "test",
      now: new Date("2026-12-13T01:30:00Z"),
      log: silent,
    });

    expect(result.dumpKey).toBe("test/db/2026-12-13/lift-2026-12-13-013000.dump.sealed");
    expect(result.filesCopied).toBe(1);
    const sealed = offsite.objects.get(result.dumpKey)!.body;
    // Sealed: the custom-format magic "PGDMP" must not be readable in the upload.
    expect(sealed.includes(Buffer.from("PGDMP"))).toBe(false);

    const dump = join(dir, "restore.dump");
    writeFileSync(dump, await open(sealed, result.dumpKey));
    const listing = execFileSync(
      pgBin ? join(pgBin, "pg_restore") : "pg_restore",
      ["--list", dump],
      {
        encoding: "utf8",
      },
    );
    expect(listing).toMatch(/TABLE identity user /);
    expect(listing).toMatch(/TABLE billing /);
    // Voice recordings live an hour or a day, so they are never copied into an archive (ADR-105).
    expect(listing).toMatch(/TABLE assistant audio /);
    expect(listing).toMatch(/TABLE DATA assistant question /);
    expect(listing).not.toMatch(/TABLE DATA assistant audio /);

    const mirrorKey = "test/files/documents/2026/12/a.sealed";
    const mirrored = offsite.objects.get(mirrorKey)!.body;
    expect((await open(mirrored, mirrorKey)).toString("utf8")).toBe("act ✓");
    // Bound to its key: the same bytes under another name do not open.
    await expect(open(mirrored, "test/files/documents/2026/12/b.sealed")).rejects.toThrow();
  });

  it("fails the run, and uploads no dump, when pg_dump fails", async () => {
    const offsite = memoryStore();
    const wrong = new URL(database.url);
    wrong.pathname = `/missing_${randomUUID().slice(0, 8)}`;
    await expect(
      runBackup({
        dumpDatabase: () => pgDumpStream(wrong.toString(), pgBin),
        files: null,
        offsite,
        keys,
        keyVersion: 1,
        prefix: "test",
        now: new Date("2026-12-13T01:30:00Z"),
        log: silent,
      }),
    ).rejects.toThrow(/pg_dump failed/);
    expect([...offsite.objects.keys()].filter((k) => k.includes("/db/"))).toEqual([]);
  });
});

describeWithDb("off-site backup job, failing upload", () => {
  let database: TempDatabase;
  beforeAll(async () => {
    database = await createMigratedDatabase();
  });
  afterAll(async () => {
    await database?.drop();
  });

  it("stops pg_dump and leaves nothing behind when the upload fails", async () => {
    const offsite = memoryStore();
    offsite.put = async (_key, body) => {
      // Read a little, then fail like a lost connection mid-upload.
      await new Promise((resolve) => body.once("data", resolve));
      body.destroy(new Error("upload refused"));
      throw new Error("upload refused");
    };
    await expect(
      runBackup({
        dumpDatabase: () => pgDumpStream(database.url, pgBin),
        files: null,
        offsite,
        keys,
        keyVersion: 1,
        prefix: "test",
        now: new Date("2026-12-13T01:30:00Z"),
        log: silent,
      }),
    ).rejects.toThrow(/upload refused/);

    // pg_dump's session on this database ends (it was killed, not left blocked).
    const name = new URL(database.url).pathname.slice(1);
    const deadline = Date.now() + 5000;
    let sessions = 1;
    const admin = new Client({ connectionString: database.url });
    await admin.connect();
    try {
      while (Date.now() < deadline) {
        const { rows } = await admin.query<{ n: string }>(
          "SELECT count(*) AS n FROM pg_stat_activity WHERE datname = $1 AND application_name = 'pg_dump'",
          [name],
        );
        sessions = Number(rows[0]!.n);
        if (sessions === 0) break;
        await new Promise((r) => setTimeout(r, 100));
      }
    } finally {
      await admin.end();
    }
    expect(sessions).toBe(0);
  });
});

const endpoint = process.env.S3_TEST_ENDPOINT;
const describeWithS3 = endpoint ? describe : describe.skip;

describeWithS3("S3 blob store for backups", () => {
  const bucket = `lift-backup-${randomUUID().slice(0, 8)}`;
  const options = {
    endpoint: endpoint ?? "http://localhost:9000",
    region: "us-east-1",
    bucket,
    accessKeyId: process.env.S3_TEST_ACCESS_KEY ?? "lift-local",
    secretAccessKey: process.env.S3_TEST_SECRET_KEY ?? "lift-local-secret",
  };

  beforeAll(async () => {
    const { S3Client, CreateBucketCommand } = await import("@aws-sdk/client-s3");
    const client = new S3Client({
      endpoint: options.endpoint,
      region: options.region,
      forcePathStyle: true,
      credentials: { accessKeyId: options.accessKeyId, secretAccessKey: options.secretAccessKey },
    });
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    client.destroy();
  });

  it("uploads in several parts, lists, streams back and removes", async () => {
    // 5 MiB is the S3 minimum part size; 11 MiB makes three parts.
    const store = createS3BlobStore({ ...options, partBytes: 5 * 1024 * 1024 });
    const body = randomBytes(11 * 1024 * 1024);
    await store.put(
      "p/db/one",
      Readable.from([body.subarray(0, 3_000_000), body.subarray(3_000_000)]),
    );
    await store.put("p/db/empty", Readable.from([]));

    const listed = (await store.list("p/db/")).map((o) => o.key).sort();
    expect(listed).toEqual(["p/db/empty", "p/db/one"]);
    expect((await buffer(await store.get("p/db/one"))).equals(body)).toBe(true);
    expect((await buffer(await store.get("p/db/empty"))).length).toBe(0);

    await store.remove("p/db/one");
    expect((await store.list("p/db/")).map((o) => o.key)).toEqual(["p/db/empty"]);
  });

  it("leaves no object when the upload stream fails", async () => {
    const store = createS3BlobStore(options);
    const failing = new Readable({
      read() {
        this.destroy(new Error("dump broke"));
      },
    });
    await expect(store.put("p/db/broken", failing)).rejects.toThrow(/dump broke/);
    expect(await store.list("p/db/broken")).toEqual([]);
  });
});
