import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  inet,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/** Postgres schema owned by the audit module (docs/DATABASE.md section 6). */
export const auditSchema = pgSchema("audit");

/** Append-only: lift_app has INSERT and SELECT only, and a trigger refuses UPDATE, DELETE and TRUNCATE for everyone. */
export const auditLog = auditSchema.table(
  "audit_log",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    actorType: text("actor_type").notNull(),
    actorId: uuid("actor_id"),
    actorLabel: text("actor_label").notNull(),
    onBehalfOf: uuid("on_behalf_of"),
    action: text().notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    before: jsonb(),
    after: jsonb(),
    reason: text(),
    requestId: uuid("request_id"),
    ip: inet(),
    userAgent: text("user_agent"),
  },
  (t) => [
    check("audit_log_actor_type_ck", sql`${t.actorType} IN ('user','system','telegram')`),
    index("audit_entity_idx").on(t.entityType, t.entityId, t.occurredAt.desc()),
    index("audit_actor_idx").on(t.actorId, t.occurredAt.desc()),
    index("audit_time_idx").on(t.occurredAt.desc()),
  ],
);
