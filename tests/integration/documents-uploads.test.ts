import { createHash } from "node:crypto";
import { Writable } from "node:stream";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  downloadFile,
  finishUpload,
  startUpload,
  uploadStatus,
} from "../../src/app/api/v1/uploads/handlers";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  assertAttachable,
  beginUpload,
  completeUpload,
  fileDownloadUrl,
  getUpload,
  scanFile,
  sweepStaleUploads,
  type UploadPolicy,
  verifyUpload,
} from "../../src/modules/documents";
import { Forbidden } from "../../src/platform/problem";
import type { UserActor } from "../../src/platform/actor";
import { createApiRoute } from "../../src/platform/http/api";
import { newId } from "../../src/platform/ids";
import { createLogger } from "../../src/platform/logger";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M2 phase 3: direct uploads (ADR-022). The type comes from an allowlist of
 * extensions with a size limit per type; the PUT URL signs the type and the
 * length; nothing is served before the worker has checked the stored size,
 * SHA-256 and magic bytes; a download needs the owning module's permission.
 */
const MB = 1024 * 1024;

function png(extra = 0): Uint8Array {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = [
    0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4,
    0x89,
  ];
  return new Uint8Array([...sig, ...ihdr, ...new Array<number>(extra).fill(7)]);
}
const pdf = () =>
  new TextEncoder().encode("%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n");
const mp4 = () =>
  new Uint8Array([
    0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 2, 0, 0x69, 0x73, 0x6f,
    0x6d, 0x69, 0x73, 0x6f, 0x32, 0, 0, 0, 8, 0x66, 0x72, 0x65, 0x65,
  ]);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const POLICY: UploadPolicy = {
  ownerModule: "servicing",
  permission: "servicing.log.write",
  allowedTypes: ["jpg", "png", "webp", "heic", "pdf", "mp4", "mov"],
};
const ACCESS = { servicing: "servicing.read", register: "register.import" } as const;

describeWithDb("documents direct uploads", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let tech: UserActor;
  let otherTech: UserActor;
  let office: UserActor;
  let outsider: UserActor;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    const user = async (permissions: UserActor["permissions"]): Promise<UserActor> => ({
      kind: "user",
      userId: await createUser(db, { role: "technician" }),
      role: "technician",
      permissions,
      requestId: newId(),
    });
    tech = await user(new Set(["servicing.read", "servicing.log.write"]));
    otherTech = await user(new Set(["servicing.read", "servicing.log.write"]));
    office = await user(new Set(["servicing.read"]));
    outsider = await user(new Set(["register.read"]));
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function lastEvent(fileId: string): Promise<string> {
    const { rows } = await db.execute<{ event_id: string }>(sql`
      SELECT event_id FROM platform.outbox
       WHERE event_type = 'documents.file.uploaded.v1' AND aggregate_id = ${fileId}
       ORDER BY id DESC LIMIT 1`);
    return rows[0]!.event_id;
  }

  /** The scan job that follows a verification (no scanner here: `skipped`, as before M5). */
  async function scan(storage: ReturnType<typeof createFakeStorage>, fileId: string) {
    const { rows } = await db.execute<{ event_id: string }>(sql`
      SELECT event_id FROM platform.outbox
       WHERE event_type = 'documents.file.stored.v1' AND aggregate_id = ${fileId}
       ORDER BY id DESC LIMIT 1`);
    return (await scanFile(db, { storage }, { fileId, eventId: rows[0]!.event_id })).outcome;
  }

  async function status(fileId: string) {
    const { rows } = await db.execute<{ upload_status: string; scan_status: string }>(
      sql`SELECT upload_status, scan_status FROM documents.file WHERE id = ${fileId}`,
    );
    return rows[0];
  }

  /** begin, PUT, complete, verify: what the browser and the worker do. */
  async function upload(
    storage: ReturnType<typeof createFakeStorage>,
    name: string,
    bytes: Uint8Array,
    declared: { sha256?: string; sizeBytes?: number } = {},
  ) {
    const begun = await beginUpload(
      db,
      tech,
      storage,
      {
        originalName: name,
        sizeBytes: declared.sizeBytes ?? bytes.byteLength,
        sha256: declared.sha256 ?? sha(bytes),
      },
      POLICY,
    );
    storage.upload(begun.uploadUrl, bytes, begun.headers["Content-Type"]);
    await completeUpload(db, tech, { fileId: begun.fileId }, POLICY);
    const outcome = await verifyUpload(db, storage, {
      fileId: begun.fileId,
      eventId: await lastEvent(begun.fileId),
    });
    if (outcome === "verified") await scan(storage, begun.fileId);
    return { ...begun, outcome };
  }

  it("verifies a photo, then serves it inline to a holder of the module's read permission", async () => {
    const storage = createFakeStorage();
    const bytes = png(100);
    const begun = await beginUpload(
      db,
      tech,
      storage,
      {
        originalName: "../cabina 1.PNG",
        sizeBytes: bytes.byteLength,
        sha256: sha(bytes).toUpperCase(),
      },
      POLICY,
      { now: () => new Date("2026-12-12T10:00:00Z") },
    );
    expect(begun.headers).toEqual({ "Content-Type": "image/png" });
    const signed = new URL(begun.uploadUrl);
    expect(signed.pathname).toMatch(/^\/incoming\/servicing\/2026\/12\/[0-9a-f-]{36}$/);
    expect(signed.searchParams.get("length")).toBe(String(bytes.byteLength));

    // Nothing is served while pending, not even to the uploader.
    await expect(
      fileDownloadUrl(db, tech, storage, { fileId: begun.fileId }, ACCESS),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await getUpload(db, tech, { fileId: begun.fileId }, POLICY)).toMatchObject({
      status: "pending",
      originalName: "cabina 1.PNG",
    });

    storage.upload(begun.uploadUrl, bytes, "image/png");
    expect((await completeUpload(db, tech, { fileId: begun.fileId }, POLICY)).status).toBe(
      "pending",
    );
    const eventId = await lastEvent(begun.fileId);
    expect(await verifyUpload(db, storage, { fileId: begun.fileId, eventId })).toBe("verified");
    expect(await verifyUpload(db, storage, { fileId: begun.fileId, eventId })).toBe("skipped");
    expect(await status(begun.fileId)).toEqual({
      upload_status: "verified",
      scan_status: "not_scanned",
    });
    // Checked but not yet scanned: still pending to the uploader and served to nobody (ADR-063).
    expect((await getUpload(db, tech, { fileId: begun.fileId }, POLICY)).status).toBe("pending");
    await expect(
      fileDownloadUrl(db, office, storage, { fileId: begun.fileId }, ACCESS),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(await scan(storage, begun.fileId)).toBe("skipped");
    expect(await scan(storage, begun.fileId)).toBe("gone");
    expect(await status(begun.fileId)).toEqual({
      upload_status: "verified",
      scan_status: "skipped",
    });

    // The checked bytes sit at the final key, which no presigned URL can write.
    expect([...storage.objects.keys()]).toEqual([`servicing/2026/12/${begun.fileId}`]);
    storage.upload(begun.uploadUrl, png(100).fill(9, 40), "image/png");
    expect(storage.objects.get(`servicing/2026/12/${begun.fileId}`)!.body).toEqual(bytes);

    const link = await fileDownloadUrl(db, office, storage, { fileId: begun.fileId }, ACCESS);
    expect(new URL(link.url).pathname).toBe(`/servicing/2026/12/${begun.fileId}`);
    const url = new URL(link.url);
    expect(url.searchParams.get("method")).toBe("GET");
    expect(url.searchParams.get("type")).toBe("image/png");
    expect(url.searchParams.get("disposition")).toMatch(/^inline; filename="cabina 1.PNG"/);

    // Another module's reader sees no such file; no read permission at all is refused.
    await expect(
      fileDownloadUrl(
        db,
        { ...outsider, permissions: new Set(["register.import"]) },
        storage,
        { fileId: begun.fileId },
        ACCESS,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      fileDownloadUrl(db, outsider, storage, { fileId: begun.fileId }, ACCESS),
    ).rejects.toBeInstanceOf(Forbidden);

    const { rows } = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${begun.fileId} ORDER BY id`);
    expect(rows.map((r) => r.action)).toEqual(["documents.file.upload", "documents.file.verify"]);
  });

  it("serves a PDF as an attachment and accepts a 150 MB video without the bytes passing the app", async () => {
    const storage = createFakeStorage();
    const doc = await upload(storage, "act.pdf", pdf());
    expect(doc.outcome).toBe("verified");
    const link = await fileDownloadUrl(db, office, storage, { fileId: doc.fileId }, ACCESS);
    expect(new URL(link.url).searchParams.get("disposition")).toMatch(/^attachment;/);

    const video = await beginUpload(
      db,
      tech,
      storage,
      { originalName: "vizita.MOV", sizeBytes: 150 * MB, sha256: "a".repeat(64) },
      POLICY,
    );
    expect(video.headers["Content-Type"]).toBe("video/quicktime");
    expect(new URL(video.uploadUrl).searchParams.get("length")).toBe(String(150 * MB));
    const small = await upload(storage, "clip.mp4", mp4());
    expect(small.outcome).toBe("verified");
  });

  it.each([
    ["an executable", "virus.exe", 100, "upload_type_not_allowed", 415],
    ["a page", "x.html", 100, "upload_type_not_allowed", 415],
    ["no extension", "photo", 100, "upload_type_not_allowed", 415],
    ["a photo over 20 MB", "big.jpg", 20 * MB + 1, "upload_too_large", 413],
    ["a PDF over 20 MB", "big.pdf", 20 * MB + 1, "upload_too_large", 413],
    ["a video over 200 MB", "big.mp4", 200 * MB + 1, "upload_too_large", 413],
  ])(
    "refuses %s before signing anything",
    async (_label, originalName, sizeBytes, code, statusCode) => {
      const storage = createFakeStorage();
      await expect(
        beginUpload(db, tech, storage, { originalName, sizeBytes, sha256: "b".repeat(64) }, POLICY),
      ).rejects.toMatchObject({ code, status: statusCode });
    },
  );

  it("refuses an upload without the module's permission", async () => {
    await expect(
      beginUpload(
        db,
        office,
        createFakeStorage(),
        { originalName: "a.png", sizeBytes: 10, sha256: "c".repeat(64) },
        POLICY,
      ),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("rejects a hash mismatch, a disguised type and a missing object, and deletes the bytes", async () => {
    const storage = createFakeStorage();
    const wrongHash = await upload(storage, "a.png", png(10), { sha256: "d".repeat(64) });
    expect(wrongHash.outcome).toBe("rejected");
    const disguised = await upload(storage, "photo.jpg", pdf());
    expect(disguised.outcome).toBe("rejected");
    for (const id of [wrongHash.fileId, disguised.fileId]) {
      expect(await status(id)).toMatchObject({ upload_status: "rejected" });
    }
    expect(storage.objects.size).toBe(0);

    const never = await beginUpload(
      db,
      tech,
      storage,
      { originalName: "b.png", sizeBytes: 33, sha256: sha(png()) },
      POLICY,
    );
    await completeUpload(db, tech, { fileId: never.fileId }, POLICY);
    const neverEvent = await lastEvent(never.fileId);
    // The storage may lag: retried until the last attempt, then rejected.
    await expect(
      verifyUpload(db, storage, { fileId: never.fileId, eventId: neverEvent, lastAttempt: false }),
    ).rejects.toThrow(/not found yet/);
    expect(
      await verifyUpload(db, storage, {
        fileId: never.fileId,
        eventId: neverEvent,
        lastAttempt: true,
      }),
    ).toBe("rejected");

    const { rows } = await db.execute<{ after: { reason: string } }>(sql`
      SELECT after FROM audit.audit_log WHERE action = 'documents.file.reject' ORDER BY id`);
    expect(rows.map((r) => r.after.reason)).toEqual(["hash_mismatch", "type_mismatch", "missing"]);
    await expect(
      fileDownloadUrl(db, office, storage, { fileId: wrongHash.fileId }, ACCESS),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("the signed URL holds the type, the length and the expiry", async () => {
    let now = new Date("2026-12-12T10:00:00Z");
    const storage = createFakeStorage("lift-test", () => now);
    const bytes = png(5);
    const begun = await beginUpload(
      db,
      tech,
      storage,
      { originalName: "a.png", sizeBytes: bytes.byteLength, sha256: sha(bytes) },
      POLICY,
      { now: () => now },
    );
    expect(() => storage.upload(begun.uploadUrl, png(6), "image/png")).toThrow(/length/);
    expect(() => storage.upload(begun.uploadUrl, bytes, "text/html")).toThrow(/type/);
    now = new Date("2026-12-12T10:16:00Z");
    expect(() => storage.upload(begun.uploadUrl, bytes, "image/png")).toThrow(/expired/);
  });

  it("only the uploader completes, polls and attaches a file; a duplicate event is ignored", async () => {
    const storage = createFakeStorage();
    const bytes = png(1);
    const begun = await beginUpload(
      db,
      tech,
      storage,
      { originalName: "a.png", sizeBytes: bytes.byteLength, sha256: sha(bytes) },
      POLICY,
    );
    await expect(
      completeUpload(db, otherTech, { fileId: begun.fileId }, POLICY),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(getUpload(db, otherTech, { fileId: begun.fileId }, POLICY)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      completeUpload(
        db,
        tech,
        { fileId: begun.fileId },
        { ...POLICY, ownerModule: "register", permission: "servicing.log.write" },
      ),
    ).rejects.toMatchObject({ code: "not_found" });

    await expect(
      assertAttachable(db, tech, { fileIds: [begun.fileId] }, POLICY),
    ).resolves.toBeUndefined();
    await expect(
      assertAttachable(db, otherTech, { fileIds: [begun.fileId] }, POLICY),
    ).rejects.toMatchObject({ code: "not_found" });

    storage.upload(begun.uploadUrl, bytes, "image/png");
    await completeUpload(db, tech, { fileId: begun.fileId }, POLICY);
    const first = await lastEvent(begun.fileId);
    // Asking again queues no second read of the file.
    await completeUpload(db, tech, { fileId: begun.fileId }, POLICY);
    const { rows: events } = await db.execute(sql`
      SELECT 1 FROM platform.outbox WHERE aggregate_id = ${begun.fileId}`);
    expect(events).toHaveLength(1);
    const second = newId();
    expect(await verifyUpload(db, storage, { fileId: begun.fileId, eventId: first })).toBe(
      "verified",
    );
    expect(await verifyUpload(db, storage, { fileId: begun.fileId, eventId: second })).toBe(
      "skipped",
    );
    await scan(storage, begun.fileId);
    expect((await completeUpload(db, tech, { fileId: begun.fileId }, POLICY)).status).toBe(
      "verified",
    );

    const rejected = await upload(storage, "b.png", png(2), { sha256: "e".repeat(64) });
    await expect(
      assertAttachable(db, tech, { fileIds: [rejected.fileId] }, POLICY),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a storage outage is retried, not a rejection", async () => {
    const storage = createFakeStorage();
    const bytes = png(3);
    const begun = await beginUpload(
      db,
      tech,
      storage,
      { originalName: "a.png", sizeBytes: bytes.byteLength, sha256: sha(bytes) },
      POLICY,
    );
    storage.upload(begun.uploadUrl, bytes, "image/png");
    await completeUpload(db, tech, { fileId: begun.fileId }, POLICY);
    const eventId = await lastEvent(begun.fileId);
    storage.failNext(1);
    await expect(verifyUpload(db, storage, { fileId: begun.fileId, eventId })).rejects.toThrow(
      /unavailable/,
    );
    expect(await status(begun.fileId)).toMatchObject({ upload_status: "pending" });
    expect(await verifyUpload(db, storage, { fileId: begun.fileId, eventId })).toBe("verified");
  });

  it("caps a user's pending uploads and sweeps abandoned ones after an hour", async () => {
    const storage = createFakeStorage();
    const uploader: UserActor = { ...tech, userId: await createUser(db, { role: "technician" }) };
    const begin = (now: Date) =>
      beginUpload(
        db,
        uploader,
        storage,
        { originalName: "a.png", sizeBytes: 10, sha256: "a".repeat(64) },
        POLICY,
        { now: () => now },
      );
    const started = await begin(new Date(Date.now() - 2 * 60 * 60 * 1000));
    storage.upload(started.uploadUrl, new Uint8Array(10), "image/png");
    for (let i = 1; i < 30; i += 1) await begin(new Date());
    await expect(begin(new Date())).rejects.toMatchObject({
      code: "upload_too_many_pending",
      status: 429,
    });

    // Also earlier tests' abandoned files: anything pending for over an hour.
    expect(await sweepStaleUploads(db, storage)).toBeGreaterThanOrEqual(1);
    expect(await status(started.fileId)).toMatchObject({ upload_status: "rejected" });
    expect(storage.objects.size).toBe(0);
    await expect(begin(new Date())).resolves.toMatchObject({ fileId: expect.any(String) });
    expect(await sweepStaleUploads(db, storage)).toBe(0);
  });

  describe("over HTTP", () => {
    const APP = "https://ops.example.test";
    let current: UserActor;
    const route = createApiRoute({
      getActor: async () => current,
      logger: createLogger({
        level: "fatal",
        destination: new Writable({ write: (_c, _e, cb) => cb() }),
      }),
      newRequestId: newId,
    });
    const post = (path: string, body: unknown, origin: string | null = APP) =>
      new Request(`${APP}/api/v1/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
        body: JSON.stringify(body),
      });

    it("begins, completes and polls an upload, then redirects a download", async () => {
      current = tech;
      const storage = createFakeStorage();
      const bytes = png(4);
      const begun = await route(
        post("uploads", {
          purpose: "servicing.media",
          originalName: "a.png",
          sizeBytes: bytes.byteLength,
          sha256: sha(bytes),
        }),
        startUpload(db, storage, APP),
      );
      expect(begun.status).toBe(200);
      const { fileId, uploadUrl, headers } = (await begun.json()) as {
        fileId: string;
        uploadUrl: string;
        headers: { "Content-Type": string };
      };
      storage.upload(uploadUrl, bytes, headers["Content-Type"]);
      const done = await route(
        post(`uploads/${fileId}/complete`, { purpose: "servicing.media" }),
        finishUpload(db, fileId, APP),
      );
      expect(await done.json()).toMatchObject({ fileId, status: "pending" });
      await verifyUpload(db, storage, { fileId, eventId: await lastEvent(fileId) });
      await scan(storage, fileId);
      const polled = await route(
        new Request(`${APP}/api/v1/uploads/${fileId}?purpose=servicing.media`),
        uploadStatus(db, fileId),
      );
      expect(await polled.json()).toMatchObject({ status: "verified" });

      current = office;
      const download = await route(
        new Request(`${APP}/api/v1/files/${fileId}`),
        downloadFile(db, storage, ACCESS, fileId),
      );
      expect(download.status).toBe(302);
      expect(download.headers.get("location")).toMatch(/^fake-s3:\/\/lift-test\/servicing\//);
      expect(download.headers.get("cache-control")).toBe("no-store");
    });

    it("refuses another origin, an unknown purpose and a bad body as problems", async () => {
      current = tech;
      const storage = createFakeStorage();
      const body = {
        purpose: "servicing.media",
        originalName: "a.png",
        sizeBytes: 10,
        sha256: "a".repeat(64),
      };
      for (const origin of ["https://evil.test", null]) {
        const refused = await route(post("uploads", body, origin), startUpload(db, storage, APP));
        expect(refused.status).toBe(403);
      }
      const unknown = await route(
        post("uploads", { ...body, purpose: "__proto__" }),
        startUpload(db, storage, APP),
      );
      expect(unknown.status).toBe(422);
      const notJson = await route(
        new Request(`${APP}/api/v1/uploads`, {
          method: "POST",
          headers: { origin: APP },
          body: "x",
        }),
        startUpload(db, storage, APP),
      );
      expect(notJson.status).toBe(422);
      const bad = await route(
        post("uploads", { ...body, sha256: "nope" }),
        startUpload(db, storage, APP),
      );
      expect(bad.status).toBe(422);
      expect(bad.headers.get("content-type")).toBe("application/problem+json");
      const wrongType = await route(
        post("uploads", { ...body, originalName: "a.svg" }),
        startUpload(db, storage, APP),
      );
      expect(await wrongType.json()).toMatchObject({
        status: 415,
        code: "upload_type_not_allowed",
      });
      expect(storage.objects.size).toBe(0);
    });
  });
});
