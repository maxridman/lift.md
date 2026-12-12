import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/** Postgres schema for platform tables (docs/DATABASE.md section 6). */
export const platformSchema = pgSchema("platform");

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

/** Events written in the same transaction as the change; the worker relays them (phase 4). */
export const outbox = platformSchema.table(
  "outbox",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    eventId: uuid("event_id").notNull().unique(),
    eventType: text("event_type").notNull(),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    payload: jsonb().notNull(),
    actorId: uuid("actor_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    attempts: integer().notNull().default(0),
    lastError: text("last_error"),
  },
  (t) => [
    index("outbox_unpublished_idx")
      .on(t.id)
      .where(sql`${t.publishedAt} IS NULL`),
    check("outbox_event_type_ck", sql`${t.eventType} ~ '^[a-z_]+(\\.[a-z_]+)+\\.v[0-9]+$'`),
  ],
);

/** Subscriber dedup: one row per (subscriber, event) handled. */
export const processedEvent = platformSchema.table(
  "processed_event",
  {
    subscriber: text().notNull(),
    eventId: uuid("event_id").notNull(),
    processedAt: timestamp("processed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.subscriber, t.eventId] })],
);

/** Idempotency-Key records for POST handlers and server actions; 48 h lifetime. */
export const idempotencyKey = platformSchema.table(
  "idempotency_key",
  {
    actorId: uuid("actor_id").notNull(),
    key: text().notNull(),
    scope: text().notNull(),
    requestHash: text("request_hash").notNull(),
    status: text().notNull(),
    response: jsonb(),
    // String mode keeps microseconds: created_at doubles as the claim's fence.
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.actorId, t.key] }),
    index("idempotency_key_created_idx").on(t.createdAt),
    check("idempotency_key_length_ck", sql`length(${t.key}) BETWEEN 8 AND 128`),
    check("idempotency_key_hash_ck", sql`${t.requestHash} ~ '^[0-9a-f]{64}$'`),
    check("idempotency_key_status_ck", sql`${t.status} IN ('in_progress','completed')`),
  ],
);

/** Integration secrets, AES-256-GCM sealed (platform/crypto). rotated_by gets its FK in phase 3. */
export const integrationCredential = platformSchema.table("integration_credential", {
  provider: text().primaryKey(),
  ciphertext: bytea().notNull(),
  nonce: bytea().notNull(),
  keyVersion: integer("key_version").notNull(),
  meta: jsonb().notNull().default({}),
  rotatedAt: timestamp("rotated_at", { withTimezone: true }).notNull().defaultNow(),
  rotatedBy: uuid("rotated_by").notNull(),
});
