import { pgSchema } from "drizzle-orm/pg-core";

/** Postgres schema owned by the servicing module (docs/DATABASE.md). Tables join in their phase. */
export const servicingSchema = pgSchema("servicing");
