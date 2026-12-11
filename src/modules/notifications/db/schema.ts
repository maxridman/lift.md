import { pgSchema } from "drizzle-orm/pg-core";

/** Postgres schema owned by the notifications module (docs/DATABASE.md). Tables join in their phase. */
export const notificationsSchema = pgSchema("notifications");
