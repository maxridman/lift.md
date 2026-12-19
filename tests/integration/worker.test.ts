import { createFakeStorage } from "../../src/integrations/s3/fake";
import { randomBytes, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import type { PgBoss } from "pg-boss";

import {
  deliver,
  DELIVER_SUBSCRIBER,
  expireStaleDeliveries,
  requestAuthEmail,
} from "../../src/modules/notifications";
import { type ActorContext } from "../../src/platform/actor";
import { createSecretBox } from "../../src/platform/crypto";
import { poolConfig } from "../../src/platform/db";
import type { Db } from "../../src/platform/db/transaction";
import { createJobs, jobId } from "../../src/platform/jobs";
import { newId } from "../../src/platform/ids";
import { emit, type JobSender, MAX_RELAY_ATTEMPTS, relayOutbox } from "../../src/platform/outbox";
import { alertAdmins, deliverHandler } from "../../src/worker/handlers/notifications";
import { subscribersOf } from "../../src/worker/subscriptions";
import { createUser } from "../factories/identity";
import { createFakeMailer } from "../../src/integrations/smtp/fake";
import {
  adminQuery,
  createMigratedDatabase,
  describeWithDb,
  type TempDatabase,
  uniqueName,
} from "./db";

/**
 * M1 phase 4 (plan row 4): the relay publishes each event exactly once with
 * two relays at once, skips duplicates, records failures; the set-password
 * link is stored sealed and only the worker sends it. The relay, pg-boss and
 * the handler run as a lift_app login, which proves the pgboss grants.
 */
const PASSWORD = randomUUID();
const box = createSecretBox(new Map([[1, randomBytes(32)]]));
const LINK = "https://ops.lift.md/set-password?token=s3cr3t-token-value";

describeWithDb("worker: outbox relay and auth emails", () => {
  let database: TempDatabase;
  const appLogin = uniqueName("it_wrk");
  let pool: Pool;
  let owner: Pool;
  let db: Db;
  let boss: PgBoss;
  let admin: ActorContext;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    await adminQuery(`CREATE ROLE ${appLogin} LOGIN PASSWORD '${PASSWORD}' IN ROLE lift_app`);
    await adminQuery(`GRANT CONNECT ON DATABASE ${database.name} TO ${appLogin}`);
    const url = new URL(database.url);
    url.username = appLogin;
    url.password = PASSWORD;
    pool = new Pool({ ...poolConfig(url.toString()), max: 8 });
    db = drizzle(pool);
    owner = new Pool({ connectionString: database.url, max: 2 });
    boss = createJobs(url.toString());
    boss.on("error", () => undefined);
    await boss.start();
    const userId = await createUser(drizzle(owner), { role: "admin" });
    admin = {
      kind: "user",
      userId,
      role: "admin",
      permissions: new Set(["identity.user.manage"]),
      requestId: newId(),
    };
  });

  afterAll(async () => {
    await boss?.stop({ graceful: false });
    await pool?.end();
    await owner?.end();
    await database?.drop();
    await adminQuery(`DROP ROLE IF EXISTS ${appLogin}`);
  });

  beforeEach(async () => {
    // Each test starts from an empty outbox and queue (as the owner: lift_app has no TRUNCATE).
    await owner.query("DELETE FROM platform.outbox");
    await owner.query("DELETE FROM pgboss.job");
  });

  const event = (type = "notifications.delivery.requested.v1") => ({
    type: type as `${string}.${string}.v${number}`,
    aggregateType: "delivery",
    aggregateId: newId(),
    payload: { deliveryId: newId() },
  });

  async function count(query: ReturnType<typeof sql>): Promise<number> {
    const { rows } = await db.execute<{ n: string }>(query);
    return Number(rows[0]?.n);
  }

  async function drain(sender: JobSender = boss): Promise<void> {
    for (;;) {
      const { published, failed } = await relayOutbox(db, sender, subscribersOf);
      if (published === 0 && failed === 0) return;
    }
  }

  it("publishes each event exactly once with two relays at once", async () => {
    await db.transaction(async (tx) => {
      for (let i = 0; i < 60; i += 1) await emit(tx, admin, event());
    });
    const relay = async () => {
      for (;;) {
        const { published } = await relayOutbox(db, boss, subscribersOf, { limit: 7 });
        if (published === 0) return;
      }
    };
    await Promise.all([relay(), relay()]);

    expect(
      await count(sql`SELECT count(*) AS n FROM platform.outbox WHERE published_at IS NULL`),
    ).toBe(0);
    expect(await count(sql`SELECT count(*) AS n FROM platform.outbox WHERE attempts <> 1`)).toBe(0);
    expect(
      await count(sql`SELECT count(*) AS n FROM pgboss.job WHERE name = ${DELIVER_SUBSCRIBER}`),
    ).toBe(60);
  });

  it("enqueues nothing twice when an event is relayed again", async () => {
    const eventId = await db.transaction((tx) => emit(tx, admin, event()));
    await drain();
    await db.execute(
      sql`UPDATE platform.outbox SET published_at = NULL WHERE event_id = ${eventId}`,
    );
    await drain();
    expect(
      await count(
        sql`SELECT count(*) AS n FROM pgboss.job WHERE id = ${jobId(DELIVER_SUBSCRIBER, eventId)}`,
      ),
    ).toBe(1);
    expect(await count(sql`SELECT count(*) AS n FROM pgboss.job`)).toBe(1);
  });

  it("marks an event without subscribers published and sends no job", async () => {
    await db.transaction((tx) => emit(tx, admin, event("register.client.created.v1")));
    await drain();
    expect(
      await count(sql`SELECT count(*) AS n FROM platform.outbox WHERE published_at IS NULL`),
    ).toBe(0);
    expect(await count(sql`SELECT count(*) AS n FROM pgboss.job`)).toBe(0);
  });

  it("records a failed send, keeps the other events, and retries later", async () => {
    const bad = await db.transaction(async (tx) => {
      await emit(tx, admin, event());
      const id = await emit(tx, admin, event());
      await emit(tx, admin, event());
      return id;
    });
    let calls = 0;
    const flaky: JobSender = {
      send: (queue, data, options) => {
        calls += 1;
        if ((data as { eventId: string }).eventId === bad) throw new Error("queue unavailable");
        return boss.send(queue, data, options);
      },
    };
    expect(await relayOutbox(db, flaky, subscribersOf)).toEqual({ published: 2, failed: 1 });
    expect(calls).toBe(3);
    const { rows } = await db.execute<{ attempts: number; last_error: string | null }>(
      sql`SELECT attempts, last_error FROM platform.outbox WHERE event_id = ${bad}`,
    );
    expect(rows[0]).toEqual({ attempts: 1, last_error: "queue unavailable" });

    // The next pass retries it; a working sender publishes it.
    expect(await relayOutbox(db, boss, subscribersOf)).toEqual({ published: 1, failed: 0 });
    expect(await count(sql`SELECT count(*) AS n FROM pgboss.job`)).toBe(3);
  });

  it("stops retrying an event after the attempt limit", async () => {
    const eventId = await db.transaction((tx) => emit(tx, admin, event()));
    await owner.query("UPDATE platform.outbox SET attempts = $1 WHERE event_id = $2", [
      MAX_RELAY_ATTEMPTS,
      eventId,
    ]);
    expect(await relayOutbox(db, boss, subscribersOf)).toEqual({ published: 0, failed: 0 });
  });

  it("notifies the job watchers once when an event gives up (M2 phase 9)", async () => {
    const eventId = await db.transaction((tx) => emit(tx, admin, event()));
    await owner.query("UPDATE platform.outbox SET attempts = $1 WHERE event_id = $2", [
      MAX_RELAY_ATTEMPTS - 1,
      eventId,
    ]);
    const broken: JobSender = {
      send: () => {
        throw new Error("queue unavailable");
      },
    };
    expect(await relayOutbox(db, broken, subscribersOf, { onGiveUp: alertAdmins })).toEqual({
      published: 0,
      failed: 1,
    });
    const { rows } = await owner.query<{ user_id: string; template: string; data: unknown }>(
      "SELECT user_id, template, data FROM notifications.notification",
    );
    expect(rows).toEqual([
      {
        user_id: admin.kind === "user" ? admin.userId : "",
        template: "platform.outbox.gave_up",
        data: { eventType: "notifications.delivery.requested.v1" },
      },
    ]);
    // Given up: the next pass neither retries nor notifies again. The only event left is
    // the alert's own Telegram copy (ADR-097), which fails its first try.
    expect(await relayOutbox(db, broken, subscribersOf, { onGiveUp: alertAdmins })).toEqual({
      published: 0,
      failed: 1,
    });
    const { rows: left } = await owner.query<{ event_type: string }>(
      "SELECT event_type FROM platform.outbox WHERE published_at IS NULL AND event_id <> $1",
      [eventId],
    );
    expect(left.map((r) => r.event_type)).toEqual(["notifications.notice.created.v1"]);
    const { rows: after } = await owner.query("SELECT 1 FROM notifications.notification");
    expect(after).toHaveLength(1);
  });

  it("gives a Telegram copy that gave up a bell alert without another Telegram copy (ADR-097)", async () => {
    await db.transaction((tx) =>
      alertAdmins(tx, { eventId: newId(), eventType: "notifications.notice.created.v1" }),
    );
    const { rows } = await owner.query<{ event_type: string }>(
      "SELECT event_type FROM platform.outbox WHERE event_type = 'notifications.notice.created.v1'",
    );
    expect(rows).toEqual([]);
    const { rows: bell } = await owner.query(
      "SELECT 1 FROM notifications.notification WHERE template = 'platform.outbox.gave_up' AND data->>'eventType' = 'notifications.notice.created.v1'",
    );
    expect(bell).toHaveLength(1);
  });

  describe("auth emails", () => {
    async function requestEmail(recipient = "ion@lift.md", locale: "ro" | "ru" | "en" = "ro") {
      return db.transaction((tx) =>
        requestAuthEmail(
          tx,
          admin,
          { template: "identity.set_password", recipient, locale, link: LINK, hours: 72 },
          box,
        ),
      );
    }

    async function nextJob() {
      const [job] = await boss.fetch(DELIVER_SUBSCRIBER);
      if (!job) throw new Error("no job");
      return job;
    }

    type DeliveryState = {
      status: string;
      attempts: number;
      secret: Buffer | null;
      last_error: string | null;
      sent_at: Date | null;
    };
    async function state(id: string): Promise<DeliveryState | undefined> {
      const { rows } = await db.execute<DeliveryState>(
        sql`SELECT status, attempts, secret_ciphertext AS secret, last_error, sent_at
              FROM notifications.delivery WHERE id = ${id}`,
      );
      return rows[0];
    }

    it("stores the link sealed and sends nothing inside the request", async () => {
      const mailer = createFakeMailer();
      const id = await requestEmail();
      const row = await state(id);
      expect(row?.status).toBe("queued");
      expect(row?.secret?.toString("latin1")).not.toContain("s3cr3t");
      const outbox = await db.execute<{ payload: unknown }>(
        sql`SELECT payload FROM platform.outbox WHERE aggregate_id = ${id}`,
      );
      expect(outbox.rows[0]?.payload).toEqual({ deliveryId: id });
      expect(JSON.stringify(outbox.rows)).not.toContain("s3cr3t");
      expect(mailer.sent).toHaveLength(0);
    });

    it("rejects a recipient that is not an email address", async () => {
      await expect(requestEmail("not-an-email")).rejects.toThrow();
    });

    it("goes from the outbox through pg-boss to the mailer, once", async () => {
      const mailer = createFakeMailer();
      const handle = deliverHandler(db, { mailer, box, storage: createFakeStorage() }, 5);
      const id = await requestEmail("maria@lift.md", "ru");
      await drain();
      const job = await nextJob();

      expect(await handle(job)).toBe("sent");
      expect(mailer.sent).toHaveLength(1);
      expect(mailer.sent[0]?.to).toBe("maria@lift.md");
      expect(mailer.sent[0]?.subject).toBe("Ваша учётная запись lift.md Operations");
      expect(mailer.sent[0]?.text).toContain(LINK);
      expect(mailer.sent[0]?.text).toContain("72 часа");

      const row = await state(id);
      expect(row?.status).toBe("sent");
      expect(row?.secret).toBeNull();
      expect(row?.sent_at).not.toBeNull();
      expect(
        await count(
          sql`SELECT count(*) AS n FROM audit.audit_log WHERE entity_id = ${id}
                AND action = 'notifications.delivery.sent' AND actor_type = 'system'`,
        ),
      ).toBe(1);

      // The same job again (a pg-boss redelivery) sends nothing.
      expect(await handle(job)).toBe("duplicate");
      expect(mailer.sent).toHaveLength(1);
    });

    it("records a failed send, keeps the secret for the retry, and gives up at the limit", async () => {
      const mailer = createFakeMailer();
      const id = await requestEmail();
      await drain();
      const { eventId } = (await nextJob()).data as { eventId: string };

      mailer.failNext(1);
      await expect(
        deliver(db, { mailer, box }, { eventId, deliveryId: id, retryCount: 0, retryLimit: 2 }),
      ).rejects.toThrow("smtp unavailable");
      const retrying = await state(id);
      expect(retrying).toMatchObject({
        status: "queued",
        attempts: 1,
        last_error: "smtp unavailable",
      });
      expect(retrying?.secret).not.toBeNull();
      // The failed attempt is not recorded as processed, so the retry runs.
      expect(
        await count(
          sql`SELECT count(*) AS n FROM platform.processed_event WHERE event_id = ${eventId}`,
        ),
      ).toBe(0);

      mailer.failNext(1);
      await expect(
        deliver(db, { mailer, box }, { eventId, deliveryId: id, retryCount: 2, retryLimit: 2 }),
      ).rejects.toThrow();
      const failed = await state(id);
      expect(failed).toMatchObject({ status: "failed", attempts: 2 });
      expect(failed?.secret).toBeNull();
      expect(
        await count(
          sql`SELECT count(*) AS n FROM audit.audit_log WHERE entity_id = ${id}
                AND action = 'notifications.delivery.failed'`,
        ),
      ).toBe(1);
      expect(mailer.sent).toHaveLength(0);
    });

    it("expires a delivery whose job never finished and wipes its secret", async () => {
      const stale = await requestEmail("old@lift.md");
      const fresh = await requestEmail("new@lift.md");
      await owner.query(
        "UPDATE notifications.delivery SET created_at = now() - interval '7 hours' WHERE id = $1",
        [stale],
      );
      expect(await expireStaleDeliveries(db)).toBe(1);
      expect(await state(stale)).toMatchObject({ status: "failed", secret: null });
      expect((await state(fresh))?.status).toBe("queued");
      expect(
        await count(
          sql`SELECT count(*) AS n FROM audit.audit_log WHERE entity_id = ${stale}
                AND action = 'notifications.delivery.failed'`,
        ),
      ).toBe(1);
    });

    async function requestCode(recipient = "ana@lift.md") {
      return db.transaction((tx) =>
        requestAuthEmail(
          tx,
          null,
          {
            template: "identity.two_factor_code",
            recipient,
            locale: "en",
            code: "042517",
            minutes: 5,
          },
          box,
        ),
      );
    }

    it("sends a sign-in code sealed like a link, and only the worker sees it (Phase 5)", async () => {
      const mailer = createFakeMailer();
      const id = await requestCode();
      expect((await state(id))?.secret?.toString("latin1")).not.toContain("042517");
      const outbox = await db.execute<{ payload: unknown }>(
        sql`SELECT payload FROM platform.outbox WHERE aggregate_id = ${id}`,
      );
      expect(JSON.stringify(outbox.rows)).not.toContain("042517");

      const outcome = await deliver(
        db,
        { mailer, box },
        { eventId: newId(), deliveryId: id, retryCount: 0, retryLimit: 5 },
      );
      expect(outcome).toBe("sent");
      expect(mailer.sent[0]?.text).toContain("042517");
      expect((await state(id))?.secret).toBeNull();
    });

    it("never sends a sign-in code that is older than its lifetime", async () => {
      const mailer = createFakeMailer();
      const id = await requestCode("late@lift.md");
      await owner.query(
        "UPDATE notifications.delivery SET created_at = now() - interval '6 minutes' WHERE id = $1",
        [id],
      );
      const outcome = await deliver(
        db,
        { mailer, box },
        { eventId: newId(), deliveryId: id, retryCount: 0, retryLimit: 5 },
      );
      expect(outcome).toBe("skipped");
      expect(mailer.sent).toHaveLength(0);
      expect(await state(id)).toMatchObject({ status: "failed", secret: null });
    });

    it("refuses a malformed sign-in code", async () => {
      await expect(
        db.transaction((tx) =>
          requestAuthEmail(
            tx,
            null,
            {
              template: "identity.two_factor_code",
              recipient: "a@lift.md",
              locale: "en",
              code: "12ab",
              minutes: 5,
            },
            box,
          ),
        ),
      ).rejects.toThrow();
    });

    it("refuses to open a secret pasted from another delivery", async () => {
      const mailer = createFakeMailer();
      const first = await requestEmail("a@lift.md");
      const second = await requestEmail("b@lift.md");
      await owner.query(
        `UPDATE notifications.delivery d
            SET secret_ciphertext = s.secret_ciphertext, secret_nonce = s.secret_nonce
           FROM notifications.delivery s WHERE d.id = $1 AND s.id = $2`,
        [second, first],
      );
      await expect(
        deliver(
          db,
          { mailer, box },
          { eventId: newId(), deliveryId: second, retryCount: 0, retryLimit: 5 },
        ),
      ).rejects.toThrow("delivery secret unreadable");
      expect((await state(second))?.last_error).toBe("delivery secret unreadable");
      expect(mailer.sent).toHaveLength(0);
    });
  });

  it("lets lift_app run pg-boss maintenance but not change queue definitions", async () => {
    await boss.supervise();
    const app = await pool.connect();
    try {
      for (const statement of [
        "DELETE FROM pgboss.queue",
        "INSERT INTO pgboss.version (version) VALUES (0)",
        "SELECT pgboss.delete_queue('notifications.deliver')",
        "CREATE TABLE pgboss.extra (id int)",
      ]) {
        await expect(app.query(statement)).rejects.toMatchObject({ code: "42501" });
      }
    } finally {
      app.release();
    }
  });
});
