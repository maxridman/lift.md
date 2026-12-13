import { createHash } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createClamdScanner, parseClamdUrl } from "../../src/integrations/clamav/clamd";
import { createFakeScanner, EICAR } from "../../src/integrations/clamav/fake";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import {
  beginUpload,
  completeUpload,
  fileDownloadUrl,
  getUpload,
  readStoredFile,
  rescanFiles,
  scanFile,
  storeFile,
  type UploadPolicy,
  verifyUpload,
} from "../../src/modules/documents";
import type { UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M5 phase 1 (ADR-023, ADR-063): every file a person or another system sent
 * is scanned before anyone is served it. Infected files are never served or
 * read again and their bytes are deleted; a scanner failure leaves the file
 * unserved; files stored before scanning existed are rescanned in batches.
 */
const POLICY: UploadPolicy = {
  ownerModule: "servicing",
  permission: "servicing.log.write",
  allowedTypes: ["pdf", "png"],
};
const ACCESS = { servicing: "servicing.read", register: "register.import" } as const;
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const pdf = (extra = "") =>
  new TextEncoder().encode(`%PDF-1.7\n1 0 obj\n<<>>\nendobj\n${extra}\ntrailer\n<<>>\n%%EOF\n`);

describeWithDb("documents malware scanning", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let tech: UserActor;
  let importer: UserActor;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    tech = {
      kind: "user",
      userId: await createUser(db, { role: "technician" }),
      role: "technician",
      permissions: new Set(["servicing.read", "servicing.log.write"]),
      requestId: newId(),
    };
    importer = {
      kind: "user",
      userId: await createUser(db, { role: "admin" }),
      role: "admin",
      permissions: new Set(["register.import"]),
      requestId: newId(),
    };
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function storedEvent(fileId: string): Promise<string> {
    const { rows } = await db.execute<{ event_id: string }>(sql`
      SELECT event_id FROM platform.outbox
       WHERE event_type = 'documents.file.stored.v1' AND aggregate_id = ${fileId}
       ORDER BY id DESC LIMIT 1`);
    return rows[0]!.event_id;
  }

  async function scanStatus(fileId: string): Promise<string | undefined> {
    const { rows } = await db.execute<{ scan_status: string }>(
      sql`SELECT scan_status FROM documents.file WHERE id = ${fileId}`,
    );
    return rows[0]?.scan_status;
  }

  /** begin, PUT, complete, verify: the scan is then queued. */
  async function verified(storage: ReturnType<typeof createFakeStorage>, bytes: Uint8Array) {
    const begun = await beginUpload(
      db,
      tech,
      storage,
      { originalName: "act.pdf", sizeBytes: bytes.byteLength, sha256: sha(bytes) },
      POLICY,
    );
    storage.upload(begun.uploadUrl, bytes, "application/pdf");
    await completeUpload(db, tech, { fileId: begun.fileId }, POLICY);
    const { rows } = await db.execute<{ event_id: string }>(sql`
      SELECT event_id FROM platform.outbox
       WHERE event_type = 'documents.file.uploaded.v1' AND aggregate_id = ${begun.fileId}`);
    expect(
      await verifyUpload(db, storage, { fileId: begun.fileId, eventId: rows[0]!.event_id }),
    ).toBe("verified");
    return begun.fileId;
  }

  it("serves a clean file only after its scan, and audits the result", async () => {
    const storage = createFakeStorage();
    const scanner = createFakeScanner();
    const fileId = await verified(storage, pdf());
    expect(await scanStatus(fileId)).toBe("not_scanned");
    await expect(fileDownloadUrl(db, tech, storage, { fileId }, ACCESS)).rejects.toMatchObject({
      code: "not_found",
    });

    const eventId = await storedEvent(fileId);
    expect(await scanFile(db, { storage, scanner }, { fileId, eventId })).toEqual({
      outcome: "clean",
    });
    expect(await scanStatus(fileId)).toBe("clean");
    expect((await getUpload(db, tech, { fileId }, POLICY)).status).toBe("verified");
    expect((await fileDownloadUrl(db, tech, storage, { fileId }, ACCESS)).mimeType).toBe(
      "application/pdf",
    );
    // The same event again changes nothing and scans nothing.
    expect((await scanFile(db, { storage, scanner }, { fileId, eventId })).outcome).toBe("gone");
    expect(scanner.scanned).toBe(1);
    const { rows } = await db.execute<{ action: string }>(sql`
      SELECT action FROM audit.audit_log WHERE entity_id = ${fileId}`);
    expect(rows.map((r) => r.action)).toContain("documents.file.scan");
  });

  it("blocks an infected file for good: no download, no reading, bytes deleted", async () => {
    const storage = createFakeStorage();
    const scanner = createFakeScanner();
    const fileId = await verified(storage, pdf(EICAR));
    const result = await scanFile(
      db,
      { storage, scanner },
      { fileId, eventId: await storedEvent(fileId) },
    );
    expect(result).toMatchObject({
      outcome: "infected",
      fileId,
      ownerModule: "servicing",
      signature: "Eicar-Test-Signature",
    });
    expect(await scanStatus(fileId)).toBe("infected");
    expect([...storage.objects.keys()]).toEqual([]);
    expect((await getUpload(db, tech, { fileId }, POLICY)).status).toBe("rejected");
    await expect(fileDownloadUrl(db, tech, storage, { fileId }, ACCESS)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      readStoredFile(db, tech, storage, {
        fileId,
        ownerModule: "servicing",
        permission: "servicing.read",
        maxBytes: 1024 * 1024,
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    const { rows } = await db.execute<{ after: { signature: string } }>(sql`
      SELECT after FROM audit.audit_log
       WHERE entity_id = ${fileId} AND action = 'documents.file.infected'`);
    expect(rows[0]!.after.signature).toBe("Eicar-Test-Signature");
  });

  it("keeps a file unserved when the scanner fails, and scans it on the retry", async () => {
    const storage = createFakeStorage();
    const scanner = createFakeScanner();
    const fileId = await verified(storage, pdf("retry"));
    const eventId = await storedEvent(fileId);
    scanner.failNext();
    await expect(scanFile(db, { storage, scanner }, { fileId, eventId })).rejects.toThrow(
      "scanner unavailable",
    );
    expect(await scanStatus(fileId)).toBe("not_scanned");
    await expect(fileDownloadUrl(db, tech, storage, { fileId }, ACCESS)).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await scanFile(db, { storage, scanner }, { fileId, eventId })).outcome).toBe("clean");
  });

  it("scans stored imports too, but lets the platform parse one that waits for its scan", async () => {
    const storage = createFakeStorage();
    const stored = await storeFile(db, importer, storage, {
      ownerModule: "register",
      permission: "register.import",
      originalName: "statement.pdf",
      bytes: pdf("import"),
      allowedTypes: ["pdf"],
      maxBytes: 1024 * 1024,
    });
    expect(await scanStatus(stored.fileId)).toBe("not_scanned");
    const read = await readStoredFile(db, importer, storage, {
      fileId: stored.fileId,
      ownerModule: "register",
      permission: "register.import",
      maxBytes: 1024 * 1024,
    });
    expect(read.mimeType).toBe("application/pdf");
    await expect(
      fileDownloadUrl(db, importer, storage, { fileId: stored.fileId }, ACCESS),
    ).rejects.toMatchObject({ code: "not_found" });

    // Rendered by the platform itself: served without a scan.
    const rendered = await storeFile(db, importer, storage, {
      ownerModule: "register",
      permission: "register.import",
      originalName: "labels.pdf",
      bytes: pdf("rendered"),
      allowedTypes: ["pdf"],
      maxBytes: 1024 * 1024,
      generated: true,
    });
    expect(await scanStatus(rendered.fileId)).toBe("skipped");
    const { rows } = await db.execute(sql`
      SELECT 1 FROM platform.outbox
       WHERE event_type = 'documents.file.stored.v1' AND aggregate_id = ${rendered.fileId}`);
    expect(rows).toHaveLength(0);
  });

  it("without a scanner, marks files skipped (as before M5); the rescan picks them up later", async () => {
    const storage = createFakeStorage();
    const first = await verified(storage, pdf("a"));
    const second = await verified(storage, pdf(EICAR));
    for (const fileId of [first, second]) {
      expect(
        (await scanFile(db, { storage }, { fileId, eventId: await storedEvent(fileId) })).outcome,
      ).toBe("skipped");
      expect(await scanStatus(fileId)).toBe("skipped");
    }
    expect(await rescanFiles(db, { storage }, { requestId: newId() })).toEqual({
      scanned: 0,
      failed: 0,
      infected: [],
      next: null,
    });

    // A scanner is configured now: batches until nothing is left; the infected one is found.
    const scanner = createFakeScanner();
    // Files of the earlier tests live in other fake storages here (their objects are
    // missing): they count as failed and stay unserved, and the batches go on.
    const found: string[] = [];
    let after: string | undefined;
    let batches = 0;
    do {
      const run = await rescanFiles(
        db,
        { storage, scanner },
        { requestId: newId(), after, limit: 2 },
      );
      found.push(...run.infected.map((i) => i.fileId));
      after = run.next ?? undefined;
      batches += 1;
    } while (after && batches < 20);
    expect(after).toBeUndefined();
    expect(found).toContain(second);
    expect(await scanStatus(first)).toBe("clean");
    expect(await scanStatus(second)).toBe("infected");
  });

  // Real ClamAV (CI service; locally: docker compose up clamav, CLAMD_TEST_URL=tcp://localhost:3310).
  it.runIf(!!process.env.CLAMD_TEST_URL)(
    "a real clamd finds EICAR end to end and passes a clean file",
    async () => {
      const storage = createFakeStorage();
      const scanner = createClamdScanner(parseClamdUrl(process.env.CLAMD_TEST_URL!));
      // Real scanners match EICAR only at the start of a file, which no allowed type can
      // pass the type check with: the stored bytes are swapped after the check, as a
      // file whose type is fine but whose content is malware would look in storage.
      const bad = await verified(storage, pdf("swapped below"));
      const [key] = [...storage.objects.keys()].filter(
        (k) => k.includes(bad) && !k.startsWith("incoming/"),
      );
      storage.objects.set(key!, {
        body: new TextEncoder().encode(EICAR),
        contentType: "application/pdf",
      });
      const good = await verified(storage, pdf("fine"));
      const scan = async (fileId: string) =>
        (await scanFile(db, { storage, scanner }, { fileId, eventId: await storedEvent(fileId) }))
          .outcome;
      expect(await scan(bad)).toBe("infected");
      expect(await scan(good)).toBe("clean");
    },
    120_000,
  );
});
