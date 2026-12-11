import { pgSchema } from "drizzle-orm/pg-core";

/** Postgres schema owned by the register module (docs/DATABASE.md). Tables join in their phase. */
export const registerSchema = pgSchema("register");
