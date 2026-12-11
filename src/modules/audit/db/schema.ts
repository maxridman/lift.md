import { pgSchema } from "drizzle-orm/pg-core";

/** Postgres schema owned by the audit module (docs/DATABASE.md). Tables join in their phase. */
export const auditSchema = pgSchema("audit");
