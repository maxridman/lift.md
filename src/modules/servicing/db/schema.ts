import { bigint, index, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

/** Postgres schema owned by the servicing module (docs/DATABASE.md). Tables join in their phase. */
export const servicingSchema = pgSchema("servicing");

/**
 * Who opened which elevator page by QR and when (proof-of-visit signal, not
 * billing input). Append-only. FKs to register and identity are in the
 * hand-written part of the migration; location is not collected (ADR-018).
 */
export const qrScan = servicingSchema.table(
  "qr_scan",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    elevatorId: uuid("elevator_id").notNull(),
    qrTagId: uuid("qr_tag_id").notNull(),
    userId: uuid("user_id").notNull(),
    scannedAt: timestamp("scanned_at", { withTimezone: true }).notNull().defaultNow(),
    userAgent: text("user_agent"),
  },
  (t) => [
    index("qr_scan_elevator_idx").on(t.elevatorId, t.scannedAt.desc()),
    index("qr_scan_tag_idx").on(t.qrTagId),
    index("qr_scan_user_idx").on(t.userId),
  ],
);
