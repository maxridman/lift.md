import { pgSchema } from "drizzle-orm/pg-core";

/** Postgres schema owned by the identity module (docs/DATABASE.md). Tables join in their phase. */
export const identitySchema = pgSchema("identity");
