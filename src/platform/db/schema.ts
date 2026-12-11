import { pgSchema } from "drizzle-orm/pg-core";

/** Postgres schema for platform tables (outbox, idempotency, processed events; docs/DATABASE.md section 6). */
export const platformSchema = pgSchema("platform");
