import { randomBytes } from "node:crypto";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createFakeStorage } from "../../src/integrations/s3/fake";
import { createFakeMailer } from "../../src/integrations/smtp/fake";
import { storeFile } from "../../src/modules/documents";
import { syncCatalog } from "../../src/modules/identity";
import {
  deliver,
  listDocumentDeliveries,
  requestDocumentEmail,
} from "../../src/modules/notifications";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

const box = createSecretBox(new Map([[1, randomBytes(32)]]));

/**
 * M8 phase 3 (ADR-061): a document email is queued with its checks in the
 * caller's transaction and sent once by the worker with its files attached;
 * a final failure rings the bell and keeps no address.
 */
describeWithDb("document emails", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let admin: UserActor;
  const storage = createFakeStorage();

  function actor(permissions: readonly PermissionCode[]): UserActor {
    return { ...admin, permissions: new Set(permissions), requestId: newId() };
  }

  const pdf = (size: number) => {
    const bytes = new Uint8Array(size);
    bytes.set(new TextEncoder().encode("%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n"));
    return bytes;
  };

  async function billingFile(size = 2000) {
    return storeFile(db, admin, storage, {
      ownerModule: "billing",
      permission: "billing.read",
      originalName: "act SW-2026-00001.pdf",
      bytes: pdf(size),
      allowedTypes: ["pdf"],
      maxBytes: 20 * 1024 * 1024,
      // A statement PDF the platform rendered (scanned files are covered in documents-scan).
      generated: true,
    });
  }

  const data = {
    company: { name: "SRL „Test Lift”", email: "office@example.test", phone: "022 00-00-00" },
    client: "Asociația Test",
    period: { kind: "month", month: "2026-11" },
    statements: [{ number: "SW-2026-00001", totalBani: "123456" }],
    invoice: { reference: "AAA 123", totalBani: "123456", dueDate: "2026-12-20" },
    reference: "SW-2026-00001",
  };

  const request = (ctx: UserActor, fileIds: string[], over: Record<string, unknown> = {}) =>
    db.transaction((tx) =>
      requestDocumentEmail(tx, ctx, {
        template: "billing.documents",
        recipient: "client@example.test",
        locale: "ro",
        data,
        fileIds,
        related: { type: "billing.statement", id: STATEMENT },
        ...over,
      }),
    );
  const STATEMENT = "0194f1c2-0000-7000-8000-0000000000aa";

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    await syncCatalog(db);
    admin = {
      kind: "user",
      userId: await createUser(db, { role: "global_admin" }),
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("queues with checks, then sends once with the files attached", async () => {
    const file = await billingFile();
    await expect(request(actor(["billing.read"]), [file.fileId])).rejects.toBeInstanceOf(Forbidden);
    await expect(request(admin, [newId()])).rejects.toMatchObject({ code: "attachment_missing" });
    await expect(
      request(admin, [file.fileId], { data: { ...data, extra: "<b>" } }),
    ).rejects.toThrow();
    await expect(
      request(admin, [file.fileId], { related: { type: "sales.offer", id: STATEMENT } }),
    ).rejects.toBeInstanceOf(Forbidden);
    const big = await billingFile(11 * 1024 * 1024);
    await expect(request(admin, [big.fileId])).rejects.toMatchObject({
      code: "attachments_too_large",
    });

    const id = await request(admin, [file.fileId]);
    const mailer = createFakeMailer();
    const eventId = newId();
    const job = { eventId, deliveryId: id, retryCount: 0, retryLimit: 5 };
    expect(await deliver(db, { mailer, box, storage }, job)).toBe("sent");
    expect(await deliver(db, { mailer, box, storage }, job)).toBe("duplicate");
    expect(await deliver(db, { mailer, box, storage }, { ...job, eventId: newId() })).toBe(
      "skipped",
    );
    expect(mailer.sent).toHaveLength(1);
    const mail = mailer.sent[0]!;
    expect(mail.to).toBe("client@example.test");
    expect(mail.replyTo).toBe("office@example.test");
    expect(mail.subject).toContain("Noiembrie 2026");
    expect(mail.text).toContain("SW-2026-00001");
    expect(mail.text).toContain("AAA 123");
    expect(mail.attachments).toHaveLength(1);
    const sent = createHash("sha256").update(mail.attachments![0]!.content).digest("hex");
    expect(sent).toBe(file.sha256);

    const log = await listDocumentDeliveries(db, admin, {
      relatedType: "billing.statement",
      relatedIds: [STATEMENT],
    });
    expect(log[0]).toMatchObject({ id, status: "sent", reference: "SW-2026-00001" });
    await expect(
      listDocumentDeliveries(db, actor(["billing.email.send"]), {
        relatedType: "billing.statement",
        relatedIds: [STATEMENT],
      }),
    ).rejects.toBeInstanceOf(Forbidden);
  });

  it("retries a failed send, then gives up with a bell and no address kept", async () => {
    const file = await billingFile();
    const id = await request(admin, [file.fileId]);
    const mailer = {
      async send() {
        throw new Error("550 <client@example.test>: Recipient address rejected");
      },
    };
    const job = { eventId: newId(), deliveryId: id, retryCount: 0, retryLimit: 1 };
    await expect(deliver(db, { mailer, box, storage }, job)).rejects.toThrow();
    await expect(
      deliver(db, { mailer, box, storage }, { ...job, eventId: newId(), retryCount: 1 }),
    ).rejects.toThrow();
    const { rows } = await db.execute<{ status: string; last_error: string; attempts: number }>(
      sql`SELECT status, last_error, attempts FROM notifications.delivery WHERE id = ${id}`,
    );
    expect(rows[0]).toMatchObject({ status: "failed", attempts: 2 });
    expect(rows[0]!.last_error).not.toContain("@");
    const bells = await db.execute<{ data: { reference: string; statementId: string } }>(sql`
      SELECT data FROM notifications.notification WHERE template = 'billing.email.failed'`);
    expect(bells.rows.length).toBeGreaterThan(0);
    expect(bells.rows[0]!.data).toEqual({ reference: "SW-2026-00001", statementId: STATEMENT });
  });
});
