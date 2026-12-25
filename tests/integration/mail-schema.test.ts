import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { newId } from "../../src/platform/ids";
import { createUser as createUserRow } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/**
 * Migration 0062 (ADR-065): the mail schema's own guards. One live connection
 * per address and per owner, messages belong to their thread's mailbox, imported
 * mail only changes its Gmail flags, a sent reply is final, and threads delete
 * with everything under them.
 */
describeWithDb("mail schema guards", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let ownerId: string;
  let otherId: string;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    ownerId = await createUserRow(db, { role: "sales" });
    otherId = await createUserRow(db, { role: "accounting" });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  const state = async (query: ReturnType<typeof sql>): Promise<string | undefined> => {
    try {
      await db.execute(query);
      return undefined;
    } catch (error) {
      return (error as { cause?: { code?: string } }).cause?.code;
    }
  };

  const mailbox = (address: string, kind: "personal" | "shared", owner: string | null) => {
    const id = newId();
    return {
      id,
      insert: sql`INSERT INTO mail.mailbox (id, kind, address, owner_id, connected_by)
        VALUES (${id}, ${kind}, ${address}, ${owner}, ${owner ?? ownerId})`,
    };
  };

  const thread = async (mailboxId: string): Promise<string> => {
    const id = newId();
    await db.execute(sql`INSERT INTO mail.thread (id, mailbox_id, gmail_thread_id, last_message_at)
      VALUES (${id}, ${mailboxId}, ${`t-${id}`}, now())`);
    return id;
  };

  const message = (threadId: string, mailboxId: string, id = newId()) =>
    sql`INSERT INTO mail.message (id, thread_id, mailbox_id, gmail_id, direction, sent_at, size_bytes)
        VALUES (${id}, ${threadId}, ${mailboxId}, ${`m-${id}`}, 'in', now(), 10)`;

  it("keeps one live connection per address and one live personal mailbox per owner", async () => {
    const first = mailbox("ana@lift.md", "personal", ownerId);
    await db.execute(first.insert);
    expect(await state(mailbox("ANA@lift.md", "shared", null).insert)).toBe("23505");
    expect(await state(mailbox("ana2@lift.md", "personal", ownerId).insert)).toBe("23505");
    await db.execute(sql`UPDATE mail.mailbox SET status = 'disconnected', disconnected_at = now()
      WHERE id = ${first.id}`);
    expect(await state(mailbox("ana@lift.md", "personal", ownerId).insert)).toBeUndefined();
  });

  it("requires an owner for personal mailboxes and none for shared ones", async () => {
    expect(await state(mailbox("x@lift.md", "personal", null).insert)).toBe("23514");
    expect(await state(mailbox("y@lift.md", "shared", otherId).insert)).toBe("23514");
  });

  it("refuses a message filed under another mailbox's thread", async () => {
    const a = mailbox("office@lift.md", "shared", null);
    const b = mailbox("service@lift.md", "shared", null);
    await db.execute(a.insert);
    await db.execute(b.insert);
    const t = await thread(a.id);
    expect(await state(message(t, b.id))).toBe("23503");
    expect(await state(message(t, a.id))).toBeUndefined();
  });

  it("removes a thread with its messages, participants and attachments", async () => {
    const box = mailbox("sales@lift.md", "shared", null);
    await db.execute(box.insert);
    const t = await thread(box.id);
    const m = newId();
    await db.execute(message(t, box.id, m));
    await db.execute(sql`INSERT INTO mail.participant (message_id, role, position, address)
      VALUES (${m}, 'from', 0, 'client@example.com')`);
    await db.execute(sql`INSERT INTO mail.attachment (id, message_id, filename, mime_type, size_bytes, state)
      VALUES (${newId()}, ${m}, 'a.pdf', 'application/pdf', 5, 'remote')`);
    await db.execute(sql`DELETE FROM mail.thread WHERE id = ${t}`);
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT (SELECT count(*) FROM mail.message WHERE id = ${m})
           + (SELECT count(*) FROM mail.participant WHERE message_id = ${m})
           + (SELECT count(*) FROM mail.attachment WHERE message_id = ${m}) AS n`);
    expect(Number(rows[0]?.n)).toBe(0);
  });

  it("keeps a sent reply final and only lets a failed one be queued again", async () => {
    const box = mailbox("replies@lift.md", "shared", null);
    await db.execute(box.insert);
    const t = await thread(box.id);
    const id = newId();
    await db.execute(sql`INSERT INTO mail.outgoing
        (id, thread_id, mailbox_id, requested_by, kind, subject, to_addresses, body, with_signature)
      VALUES (${id}, ${t}, ${box.id}, ${ownerId}, 'reply', 'Re: Hi', ARRAY['c@example.com'], 'Hi', true)`);
    await db.execute(
      sql`UPDATE mail.outgoing SET status = 'failed', error_code = 'unavailable' WHERE id = ${id}`,
    );
    await db.execute(sql`UPDATE mail.outgoing SET status = 'queued' WHERE id = ${id}`);
    await db.execute(
      sql`UPDATE mail.outgoing SET status = 'sent', sent_at = now(), gmail_id = 'g1' WHERE id = ${id}`,
    );
    expect(
      await state(sql`UPDATE mail.outgoing SET status = 'queued', sent_at = NULL WHERE id = ${id}`),
    ).toBe("23514");
    expect(await state(sql`UPDATE mail.outgoing SET gmail_id = 'g2' WHERE id = ${id}`)).toBe(
      "23514",
    );
  });

  it("keeps a discarded message final, and a sent one when its quoted message goes", async () => {
    const box = mailbox("discard@lift.md", "shared", null);
    await db.execute(box.insert);
    const t = await thread(box.id);
    const m = newId();
    await db.execute(message(t, box.id, m));
    const add = (id: string) => sql`INSERT INTO mail.outgoing
        (id, thread_id, mailbox_id, requested_by, kind, subject, source_message_id, to_addresses, body, with_signature)
      VALUES (${id}, ${t}, ${box.id}, ${ownerId}, 'reply', 'Re: Hi', ${m}, ARRAY['c@example.com'], 'Hi', true)`;
    const dropped = newId();
    const sent = newId();
    await db.execute(add(dropped));
    await db.execute(add(sent));
    // Only a failed message can be discarded.
    expect(
      await state(sql`UPDATE mail.outgoing SET status = 'discarded' WHERE id = ${dropped}`),
    ).toBe("23514");
    await db.execute(sql`UPDATE mail.outgoing SET status = 'failed' WHERE id = ${dropped}`);
    await db.execute(sql`UPDATE mail.outgoing SET status = 'discarded' WHERE id = ${dropped}`);
    expect(await state(sql`UPDATE mail.outgoing SET status = 'queued' WHERE id = ${dropped}`)).toBe(
      "23514",
    );
    await db.execute(
      sql`UPDATE mail.outgoing SET status = 'sent', sent_at = now(), gmail_id = 'g9' WHERE id = ${sent}`,
    );
    await db.execute(sql`DELETE FROM mail.message WHERE id = ${m}`);
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM mail.outgoing
       WHERE id IN (${dropped}, ${sent}) AND source_message_id IS NULL`);
    expect(rows[0]?.n).toBe(2);
  });

  it("ties replies to a conversation and new messages to none", async () => {
    const box = mailbox("kinds@lift.md", "shared", null);
    await db.execute(box.insert);
    const t = await thread(box.id);
    const add = (kind: string, threadId: string | null) =>
      state(sql`INSERT INTO mail.outgoing
          (id, thread_id, mailbox_id, requested_by, kind, subject, to_addresses, body, with_signature)
        VALUES (${newId()}, ${threadId}, ${box.id}, ${ownerId}, ${kind}, 'Hi', ARRAY['c@example.com'], 'Hi', true)`);
    expect(await add("new", t)).toBe("23514");
    expect(await add("reply", null)).toBe("23514");
    expect(await add("chat", t)).toBe("23514");
    expect(await add("new", null)).not.toBe("23514");
  });

  it("only takes a new reply as queued", async () => {
    const box = mailbox("queue@lift.md", "shared", null);
    await db.execute(box.insert);
    const t = await thread(box.id);
    expect(
      await state(sql`INSERT INTO mail.outgoing
          (id, thread_id, mailbox_id, requested_by, kind, subject, to_addresses, body, with_signature, status, sent_at)
        VALUES (${newId()}, ${t}, ${box.id}, ${ownerId}, 'reply', 'Re: Hi', ARRAY['c@example.com'], 'Hi', true, 'sent', now())`),
    ).toBe("23514");
  });

  it("bounds header values that are indexed, so one crafted email can't break the sync", async () => {
    const box = mailbox("bounds@lift.md", "shared", null);
    await db.execute(box.insert);
    const t = await thread(box.id);
    const m = newId();
    await db.execute(message(t, box.id, m));
    expect(
      await state(sql`INSERT INTO mail.participant (message_id, role, position, address)
        VALUES (${m}, 'to', 0, ${`${"a".repeat(400)}@example.com`})`),
    ).toBe("23514");
    expect(
      await state(sql`INSERT INTO mail.message
          (id, thread_id, mailbox_id, gmail_id, rfc_message_id, direction, sent_at, size_bytes)
        VALUES (${newId()}, ${t}, ${box.id}, 'long', ${`<${"x".repeat(1000)}@x>`}, 'in', now(), 1)`),
    ).toBe("23514");
  });

  it("lets the app role change only Gmail flags on imported mail", async () => {
    const { rows } = await db.execute<Record<string, boolean>>(sql`
      SELECT has_column_privilege('lift_app', 'mail.message', 'unread', 'UPDATE') AS unread,
             has_column_privilege('lift_app', 'mail.message', 'body_html', 'UPDATE') AS body,
             has_column_privilege('lift_app', 'mail.mailbox', 'status', 'UPDATE') AS status,
             has_column_privilege('lift_app', 'mail.mailbox', 'owner_id', 'UPDATE') AS owner,
             has_table_privilege('lift_app', 'mail.participant', 'UPDATE') AS participant,
             has_table_privilege('lift_app', 'mail.mailbox', 'DELETE') AS mailbox_delete,
             has_schema_privilege('lift_readonly', 'mail', 'USAGE') AS readonly`);
    expect(rows[0]).toEqual({
      unread: true,
      body: false,
      status: true,
      owner: false,
      participant: false,
      mailbox_delete: false,
      readonly: false,
    });
  });

  it("seeds the public mail providers", async () => {
    const { rows } = await db.execute<{ n: number }>(
      sql`SELECT count(*) AS n FROM mail.public_domain WHERE domain IN ('GMAIL.com', 'mail.ru')`,
    );
    expect(Number(rows[0]?.n)).toBe(2);
  });
});
