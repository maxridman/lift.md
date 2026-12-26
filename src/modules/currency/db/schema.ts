import { sql } from "drizzle-orm";
import {
  check,
  date,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/** Exchange rates (ADR-107): lei for one unit of a currency on a day. */
export const currencySchema = pgSchema("currency");

/** The National Bank's official rates, read once a day by the worker. */
export const officialRate = currencySchema.table(
  "official_rate",
  {
    currency: text().notNull(),
    day: date({ mode: "string" }).notNull(),
    rate: numeric({ precision: 14, scale: 6 }).notNull(),
    readAt: timestamp("read_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.currency] }),
    check("official_rate_ck", sql`${t.rate} > 0`),
  ],
);

/**
 * Our bank's rates (FinComBank, branch no. 3), which contracts follow: read
 * by the worker through a service (ADR-110) or typed by accounting. What a
 * person typed is never replaced by what was read.
 */
export const bankRate = currencySchema.table(
  "bank_rate",
  {
    currency: text().notNull(),
    day: date({ mode: "string" }).notNull(),
    /** The bank buys the currency from us. */
    buy: numeric({ precision: 14, scale: 6 }).notNull(),
    /** The bank sells the currency to us. */
    sell: numeric({ precision: 14, scale: 6 }).notNull(),
    /** Who typed it; empty when the worker read it. */
    updatedBy: uuid("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.currency] }),
    check("bank_rate_ck", sql`${t.buy} > 0 AND ${t.sell} >= ${t.buy}`),
  ],
);

/**
 * Past days the service has answered for (ADR-110), also with no board of
 * their own: each is asked once after it ends, and again only after a failure.
 */
export const bankDayRead = currencySchema.table("bank_day_read", {
  day: date({ mode: "string" }).primaryKey(),
  readAt: timestamp("read_at", { withTimezone: true }).notNull(),
});
