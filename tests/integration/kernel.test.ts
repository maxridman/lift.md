import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client, Pool } from "pg";

import { history, recordAudit } from "../../src/modules/audit";
import { type ActorContext, systemActor } from "../../src/platform/actor";
import { type Db, inTransaction } from "../../src/platform/db/transaction";
import { idempotent } from "../../src/platform/idempotency";
import { newId } from "../../src/platform/ids";
import { emit, markProcessed } from "../../src/platform/outbox";
import { DomainError, Forbidden } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

const accountant: ActorContext = {
  kind: "user",
  userId: newId(),
  role: "accounting",
  permissions: new Set(["audit.read", "register.read"]),
  requestId: newId(),
};
const outsider: ActorContext = { ...accountant, userId: newId(), permissions: new Set() };

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error instanceof DomainError ? error.code : (error as { code?: string }).code;
  }
}

describeWithDb("platform kernel on Postgres", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: Db;

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    // Actor columns reference identity."user" (migration 0006).
    await createUser(db, { id: accountant.userId, role: "accounting" });
    await createUser(db, { id: outsider.userId, role: "sales" });
  });

  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  async function outboxCount(): Promise<number> {
    const result = await db.execute<{ n: string }>(sql`SELECT count(*) AS n FROM platform.outbox`);
    return Number(result.rows[0]?.n);
  }

  describe("outbox", () => {
    it("writes the event in the caller's transaction and rolls back with it", async () => {
      const before = await outboxCount();
      await expect(
        inTransaction(db, async (tx) => {
          await emit(tx, accountant, {
            type: "register.client.created.v1",
            aggregateType: "client",
            aggregateId: newId(),
            payload: { clientId: "x" },
          });
          throw new Error("the business write failed");
        }),
      ).rejects.toThrow();
      expect(await outboxCount()).toBe(before);

      const eventId = await inTransaction(db, (tx) =>
        emit(tx, accountant, {
          type: "register.client.created.v1",
          aggregateType: "client",
          aggregateId: newId(),
          payload: { clientId: "x" },
        }),
      );
      const rows = await db.execute(
        sql`SELECT event_id, actor_id, published_at FROM platform.outbox WHERE event_id = ${eventId}`,
      );
      expect(rows.rows).toEqual([
        { event_id: eventId, actor_id: accountant.userId, published_at: null },
      ]);
    });

    it("refuses event types without a module, a name and a version", async () => {
      await expect(
        emit(db, accountant, {
          // @ts-expect-error: the type demands a .vN suffix
          type: "client_created",
          aggregateType: "client",
          aggregateId: "1",
          payload: {},
        }),
      ).rejects.toThrow();
    });

    it("marks an event processed once per subscriber", async () => {
      const eventId = newId();
      expect(await markProcessed(db, "notifications.welcome", eventId)).toBe(true);
      expect(await markProcessed(db, "notifications.welcome", eventId)).toBe(false);
      expect(await markProcessed(db, "audit.mirror", eventId)).toBe(true);
    });
  });

  describe("idempotent", () => {
    const scope = "POST /api/v1/payments";
    const request = (key: string, body: unknown, actorId = accountant.userId) => ({
      actorId,
      key,
      scope,
      body,
    });

    it("runs once and replays the stored response for the same key and body", async () => {
      const key = `key-${newId()}`;
      let runs = 0;
      const first = await idempotent(db, request(key, { a: 1 }), async () => {
        runs += 1;
        return { paymentId: "p1" };
      });
      const second = await idempotent(db, request(key, { a: 1 }), async () => {
        runs += 1;
        return { paymentId: "p2" };
      });
      expect(first).toEqual({ replayed: false, response: { paymentId: "p1" } });
      expect(second).toEqual({ replayed: true, response: { paymentId: "p1" } });
      expect(runs).toBe(1);
    });

    it("treats body key order as the same request", async () => {
      const key = `key-${newId()}`;
      await idempotent(db, request(key, { a: 1, b: 2 }), async () => "ok");
      const again = await idempotent(db, request(key, { b: 2, a: 1 }), async () => "second");
      expect(again.replayed).toBe(true);
    });

    it("refuses the same key with a different body (422 idempotency_key_reused)", async () => {
      const key = `key-${newId()}`;
      await idempotent(db, request(key, { a: 1 }), async () => "ok");
      expect(await codeOf(idempotent(db, request(key, { a: 2 }), async () => "x"))).toBe(
        "idempotency_key_reused",
      );
    });

    it("refuses a duplicate while the first is still running (409 idempotency_in_progress)", async () => {
      const key = `key-${newId()}`;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const first = idempotent(db, request(key, {}), async () => {
        await gate;
        return "first";
      });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await codeOf(idempotent(db, request(key, {}), async () => "dup"))).toBe(
        "idempotency_in_progress",
      );
      release();
      expect((await first).response).toBe("first");
    });

    it("rolls back the work and frees the key when the work fails", async () => {
      const key = `key-${newId()}`;
      const before = await outboxCount();
      await expect(
        idempotent(db, request(key, {}), async (tx) => {
          await emit(tx, accountant, {
            type: "billing.payment.recorded.v1",
            aggregateType: "payment",
            aggregateId: "p",
            payload: {},
          });
          throw new Error("work failed");
        }),
      ).rejects.toThrow("work failed");
      expect(await outboxCount()).toBe(before);
      const retry = await idempotent(db, request(key, {}), async () => "retried");
      expect(retry).toEqual({ replayed: false, response: "retried" });
    });

    it("refuses keys shorter than 8 or longer than 128 characters", async () => {
      for (const key of ["short", "x".repeat(129)]) {
        expect(await codeOf(idempotent(db, request(key, {}), async () => 1))).toBe(
          "idempotency_key_invalid",
        );
      }
    });

    it("keeps keys per actor", async () => {
      const key = `key-${newId()}`;
      await idempotent(db, request(key, {}), async () => "mine");
      const other = await idempotent(db, request(key, {}, outsider.userId), async () => "theirs");
      expect(other).toEqual({ replayed: false, response: "theirs" });
    });
  });

  describe("audit", () => {
    it("records a row in the caller's transaction, with the actor and request", async () => {
      const entityId = newId();
      await inTransaction(db, (tx) =>
        recordAudit(tx, accountant, {
          action: "register.client.write",
          entityType: "client",
          entityId,
          before: null,
          after: { name: "Augustelift" },
        }),
      );
      const page = await history(accountant, { entityType: "client", entityId }, db);
      expect(page.items).toHaveLength(1);
      expect(page.items[0]).toMatchObject({
        actorType: "user",
        actorId: accountant.userId,
        action: "register.client.write",
        after: { name: "Augustelift" },
        requestId: accountant.requestId,
      });
    });

    it("rolls back with the business change", async () => {
      const entityId = newId();
      await expect(
        inTransaction(db, async (tx) => {
          await recordAudit(tx, accountant, { action: "x.y", entityType: "client", entityId });
          throw new Error("change failed");
        }),
      ).rejects.toThrow();
      expect((await history(accountant, { entityType: "client", entityId }, db)).items).toEqual([]);
    });

    it("records system actors by name and on whose behalf", async () => {
      const entityId = newId();
      const worker = systemActor("worker:efactura", [], {
        requestId: newId(),
        onBehalfOf: accountant.userId,
      });
      await recordAudit(db, worker, {
        action: "billing.efactura.upload",
        entityType: "statement_version",
        entityId,
      });
      const page = await history(accountant, { entityType: "statement_version", entityId }, db);
      expect(page.items[0]).toMatchObject({
        actorType: "system",
        actorId: null,
        actorLabel: "worker:efactura",
        onBehalfOf: accountant.userId,
      });
    });

    it("reads history newest first in pages", async () => {
      const entityId = newId();
      for (let i = 0; i < 5; i += 1) {
        await recordAudit(db, accountant, {
          action: `step.n${i}`,
          entityType: "elevator",
          entityId,
        });
      }
      const first = await history(accountant, { entityType: "elevator", entityId, limit: 3 }, db);
      expect(first.items.map((row) => row.action)).toEqual(["step.n4", "step.n3", "step.n2"]);
      const second = await history(
        accountant,
        { entityType: "elevator", entityId, limit: 3, cursor: first.nextCursor },
        db,
      );
      expect(second.items.map((row) => row.action)).toEqual(["step.n1", "step.n0"]);
      expect(second.nextCursor).toBeNull();
    });

    it("adds related entities to one feed, and only those asked for", async () => {
      const contractId = newId();
      const unitId = newId();
      await recordAudit(db, accountant, {
        action: "c.create",
        entityType: "contract",
        entityId: contractId,
      });
      await recordAudit(db, accountant, {
        action: "u.fee",
        entityType: "contract_unit",
        entityId: unitId,
      });
      await recordAudit(db, accountant, {
        action: "u.other",
        entityType: "contract_unit",
        entityId: newId(),
      });
      const page = await history(
        accountant,
        {
          entityType: "contract",
          entityId: contractId,
          also: [{ entityType: "contract_unit", entityIds: [unitId] }],
        },
        db,
      );
      expect(page.items.map((row) => row.action)).toEqual(["u.fee", "c.create"]);
    });

    it("needs audit.read to read history", async () => {
      await expect(
        history(outsider, { entityType: "client", entityId: "x" }, db),
      ).rejects.toBeInstanceOf(Forbidden);
    });

    it("cannot be updated, deleted or truncated, even by the owner", async () => {
      await recordAudit(db, accountant, { action: "a.b", entityType: "client", entityId: newId() });
      const owner = new Client({ connectionString: database.url });
      await owner.connect();
      try {
        for (const statement of [
          "UPDATE audit.audit_log SET reason = 'edited'",
          "DELETE FROM audit.audit_log",
          "TRUNCATE audit.audit_log",
        ]) {
          expect(await codeOf(owner.query(statement))).toBe("42501");
        }
      } finally {
        await owner.end();
      }
    });
  });
});
