import { createHash, randomBytes } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { clientAddressBook, staffContacts } from "../../src/composition";
import { createFakeGmail, type FakeGmail } from "../../src/integrations/gmail/fake";
import { createFakeStorage } from "../../src/integrations/s3/fake";
import { scanFile } from "../../src/modules/documents";
import { getOwnEmail } from "../../src/modules/identity";
import {
  completeConnect,
  type ConnectDeps,
  MAILBOX_AUTHORIZED,
  runConnect,
  runSync,
  startConnect,
} from "../../src/modules/mail";
import { type PermissionCode, systemActor, type UserActor } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { newId } from "../../src/platform/ids";
import { createMigratedDatabase, type TempDatabase } from "./db";

/** A database with the fake Gmail and file storage, for the mail tests. */
export interface MailWorld {
  db: NodePgDatabase;
  gmail: FakeGmail;
  storage: ReturnType<typeof createFakeStorage>;
  box: ReturnType<typeof createSecretBox>;
  contacts: typeof staffContacts;
  worker: ReturnType<typeof systemActor>;
  actor(userId: string, permissions: readonly PermissionCode[]): UserActor;
  connect(user: UserActor, input: Parameters<typeof startConnect>[3]): Promise<string>;
  sync(mailboxId: string): Promise<void>;
  /** Payloads of an event, oldest first. */
  events(type: string): Promise<unknown[]>;
  /** Runs the malware scan of every stored file (no scanner: they become servable). */
  scan(): Promise<void>;
  /** A file the user uploaded for the mail module. */
  upload(user: UserActor, name: string, bytes: Buffer, mimeType?: string): Promise<string>;
  close(): Promise<void>;
}

export async function createMailWorld(): Promise<MailWorld> {
  const database: TempDatabase = await createMigratedDatabase();
  const pool = new Pool({ connectionString: database.url, max: 4 });
  const db = drizzle(pool);
  const gmail = createFakeGmail();
  const storage = createFakeStorage();
  const box = createSecretBox(new Map([[1, randomBytes(32)]]));
  const worker = systemActor("worker:mail", ["mail.connect", "register.read", "mail.inbox.read"], {
    requestId: newId(),
  });

  const events = async (type: string) =>
    (
      await db.execute<{ payload: unknown }>(sql`
        SELECT payload FROM platform.outbox WHERE event_type = ${type} ORDER BY occurred_at, event_id`)
    ).rows.map((r) => r.payload);

  return {
    db,
    gmail,
    storage,
    box,
    worker,
    events,
    contacts: staffContacts,
    actor: (userId, permissions) => ({
      kind: "user",
      userId,
      role: "sales",
      permissions: new Set(permissions),
      requestId: newId(),
    }),
    async connect(user, input) {
      const deps: ConnectDeps = {
        box,
        gateway: gmail,
        appUrl: "https://crm.lift.md",
        staff: { ownEmail: (d, c) => getOwnEmail(d as NodePgDatabase, c) },
      };
      const { mailboxId, url } = await startConnect(db, user, deps, input);
      const back = new URL(url);
      await completeConnect(db, user, deps, {
        state: back.searchParams.get("state")!,
        code: back.searchParams.get("code")!,
      });
      const { rows } = await db.execute<{ code_id: string }>(sql`
        SELECT payload->>'codeId' AS code_id FROM platform.outbox
         WHERE event_type = ${MAILBOX_AUTHORIZED} AND aggregate_id = ${mailboxId}
         ORDER BY occurred_at DESC LIMIT 1`);
      await runConnect(db, worker, { box, gateway: gmail }, { codeId: rows[0]!.code_id });
      return mailboxId;
    },
    async sync(mailboxId) {
      for (let i = 0; i < 3; i++) {
        await runSync(
          db,
          worker,
          { box, gateway: gmail, addressBook: clientAddressBook },
          { mailboxId },
        );
      }
    },
    async scan() {
      for (const payload of await events("documents.file.stored.v1")) {
        const { fileId } = payload as { fileId: string };
        await scanFile(db, { storage }, { eventId: newId(), fileId });
      }
    },
    async upload(user, name, bytes, mimeType = "application/pdf") {
      const id = newId();
      await db.execute(sql`
        INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes,
                                    sha256, owner_module, uploaded_by, upload_status, scan_status)
        VALUES (${id}, 'files', ${`mail/${id}`}, ${name}, ${mimeType}, ${bytes.length},
                ${createHash("sha256").update(bytes).digest("hex")}, 'mail', ${user.userId}, 'verified', 'clean')`);
      storage.objects.set(`mail/${id}`, { body: new Uint8Array(bytes), contentType: mimeType });
      return id;
    },
    async close() {
      await pool.end();
      await database.drop();
    },
  };
}
