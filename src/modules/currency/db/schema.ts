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
 * Our bank's rates for companies (FinComBank, branch no. 3), typed by
 * accounting: the bank's site refuses programs. Contracts follow them.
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
    updatedBy: uuid("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.day, t.currency] }),
    check("bank_rate_ck", sql`${t.buy} > 0 AND ${t.sell} >= ${t.buy}`),
  ],
);
