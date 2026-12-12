import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import ExcelJS from "exceljs";
import { Pool } from "pg";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import { readStoredFile, storeFile } from "../../src/modules/documents";
import type { UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * M1 phase 10: stored files. The type is sniffed from the bytes, never taken
 * from the name; size limits hold; the object key never comes from the name;
 * a failed upload leaves the row rejected, not verified.
 */
async function xlsxBytes(): Promise<Uint8Array> {
  const book = new ExcelJS.Workbook();
  book.addWorksheet("Clienti").addRow(["external_ref", "legal_name"]);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

describeWithDb("documents files", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let importer: UserActor;
  let reader: UserActor;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    const userId = await createUser(db, { role: "accounting" });
    importer = {
      kind: "user",
      userId,
      role: "accounting",
      permissions: new Set(["register.import", "register.read"]),
      requestId: newId(),
    };
    reader = { ...importer, permissions: new Set(["register.read"]) };
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  const input = (bytes: Uint8Array, originalName = "../../etc/passwd clienti.xlsx") => ({
    ownerModule: "register",
    permission: "register.import" as const,
    originalName,
    bytes,
    allowedTypes: ["xlsx"] as const,
    maxBytes: 1024 * 1024,
  });

  it("stores an xlsx under a generated key with its sniffed type and sha256", async () => {
    const storage = createFakeStorage();
    const bytes = await xlsxBytes();
    const stored = await storeFile(db, importer, storage, input(bytes), {
      now: () => new Date("2026-12-12T10:00:00Z"),
    });
    expect(stored.mimeType).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    const [key] = [...storage.objects.keys()];
    expect(key).toMatch(/^register\/2026\/12\/[0-9a-f-]{36}$/);
    const { rows } = await db.execute<Record<string, unknown>>(sql`
      SELECT object_key, original_name, upload_status, size_bytes, sha256, uploaded_by
      FROM documents.file WHERE id = ${stored.fileId}`);
    expect(rows[0]).toMatchObject({
      object_key: key,
      original_name: "passwd clienti.xlsx",
      upload_status: "verified",
      uploaded_by: importer.userId,
    });
    expect(Number(rows[0]!.size_bytes)).toBe(bytes.byteLength);
    expect(rows[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);

    const read = await readStoredFile(db, importer, storage, {
      fileId: stored.fileId,
      ownerModule: "register",
      permission: "register.import",
      maxBytes: 1024 * 1024,
    });
    expect(read.bytes).toEqual(bytes);
    expect(read.originalName).toBe("passwd clienti.xlsx");
  });

  it("refuses a file whose bytes are not an allowed type, whatever its name", async () => {
    const storage = createFakeStorage();
    const text = new TextEncoder().encode("legal_name,idno\nDacia,1002600000001\n");
    await expect(storeFile(db, importer, storage, input(text))).rejects.toMatchObject({
      code: "file_type_not_allowed",
    });
    expect(storage.objects.size).toBe(0);
  });

  it("stores an XML file only when XML is allowed and the bytes are XML", async () => {
    const storage = createFakeStorage();
    const xml = new TextEncoder().encode('<?xml version="1.0"?><ROWDATA/>');
    const asXml = { ...input(xml, "extras.xml"), allowedTypes: ["xml"] as const };
    await expect(storeFile(db, importer, storage, asXml)).resolves.toMatchObject({
      mimeType: "application/xml",
    });
    await expect(storeFile(db, importer, storage, input(xml, "extras.xml"))).rejects.toMatchObject({
      code: "file_type_not_allowed",
    });
    const notXml = new TextEncoder().encode("<ROWDATA/>");
    await expect(
      storeFile(db, importer, storage, { ...asXml, bytes: notXml }),
    ).rejects.toMatchObject({ code: "file_type_not_allowed" });
  });

  it("refuses an empty or oversized file", async () => {
    const storage = createFakeStorage();
    await expect(storeFile(db, importer, storage, input(new Uint8Array()))).rejects.toMatchObject({
      code: "file_empty",
    });
    const big = await xlsxBytes();
    await expect(
      storeFile(db, importer, storage, { ...input(big), maxBytes: big.byteLength - 1 }),
    ).rejects.toMatchObject({ code: "file_too_large" });
  });

  it("refuses a workbook that would inflate far beyond its size (zip bomb)", async () => {
    const storage = createFakeStorage();
    const book = new ExcelJS.Workbook();
    book.addWorksheet("Clienti").addRow(["a".repeat(3_000_000)]);
    const bomb = new Uint8Array(await book.xlsx.writeBuffer());
    expect(bomb.byteLength).toBeLessThan(50_000);
    await expect(storeFile(db, importer, storage, input(bomb))).rejects.toMatchObject({
      code: "file_archive_unsafe",
    });
    expect(storage.objects.size).toBe(0);
  });

  it("needs the permission the owning module names", async () => {
    const storage = createFakeStorage();
    await expect(storeFile(db, reader, storage, input(await xlsxBytes()))).rejects.toMatchObject({
      code: "forbidden",
    });
  });

  it("marks the row rejected when the storage write fails", async () => {
    const storage = createFakeStorage();
    storage.failNext(1);
    await expect(storeFile(db, importer, storage, input(await xlsxBytes()))).rejects.toThrow(
      /storage unavailable/,
    );
    const { rows } = await db.execute<{ upload_status: string }>(sql`
      SELECT upload_status FROM documents.file WHERE uploaded_by = ${importer.userId}
      ORDER BY created_at DESC LIMIT 1`);
    expect(rows[0]!.upload_status).toBe("rejected");
  });

  it("does not hand a file to another module or to a caller without the permission", async () => {
    const storage = createFakeStorage();
    const { fileId } = await storeFile(db, importer, storage, input(await xlsxBytes()));
    const read = {
      fileId,
      ownerModule: "billing",
      permission: "register.import" as const,
      maxBytes: 1e6,
    };
    await expect(readStoredFile(db, importer, storage, read)).rejects.toMatchObject({
      code: "not_found",
    });
    await expect(
      readStoredFile(db, reader, storage, { ...read, ownerModule: "register" }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });
});
