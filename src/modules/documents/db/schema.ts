import { pgSchema } from "drizzle-orm/pg-core";

/** Postgres schema owned by the documents module (docs/DATABASE.md). Tables join in their phase. */
export const documentsSchema = pgSchema("documents");
