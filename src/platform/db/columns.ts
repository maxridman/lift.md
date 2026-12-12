import { customType } from "drizzle-orm/pg-core";

/** A Postgres daterange as its text form, e.g. "[2026-01-01,)" (register, billing). */
export const daterange = customType<{ data: string }>({ dataType: () => "daterange" });
