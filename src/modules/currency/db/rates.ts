import { and, desc, eq, gte, lte, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { bankDayRead, bankRate, officialRate } from "./schema";

/** Data access for exchange rates (ADR-107). */

export type OfficialRateRow = typeof officialRate.$inferSelect;
export type BankRateRow = typeof bankRate.$inferSelect;

export async function selectOfficialDays(
  db: DbExecutor,
  from: string,
  to: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ day: officialRate.day })
    .from(officialRate)
    .where(and(gte(officialRate.day, from), lte(officialRate.day, to)));
  return rows.map((r) => r.day);
}

/** The rates of the days given, newest first. */
export async function selectOfficialRates(
  db: DbExecutor,
  from: string,
  to: string,
  currency?: string,
): Promise<OfficialRateRow[]> {
  return db
    .select()
    .from(officialRate)
    .where(
      and(
        gte(officialRate.day, from),
        lte(officialRate.day, to),
        currency ? eq(officialRate.currency, currency) : undefined,
      ),
    )
    .orderBy(desc(officialRate.day), officialRate.currency);
}

export async function selectBankRates(
  db: DbExecutor,
  from: string,
  to: string,
): Promise<BankRateRow[]> {
  return db
    .select()
    .from(bankRate)
    .where(and(gte(bankRate.day, from), lte(bankRate.day, to)))
    .orderBy(desc(bankRate.day), bankRate.currency);
}

/** Past days the bank rate service has already answered for. */
export async function selectBankDaysRead(db: DbExecutor, from: string): Promise<string[]> {
  const rows = await db
    .select({ day: bankDayRead.day })
    .from(bankDayRead)
    .where(gte(bankDayRead.day, from));
  return rows.map((r) => r.day);
}

export async function insertBankDayRead(db: DbExecutor, day: string, readAt: Date): Promise<void> {
  await db.insert(bankDayRead).values({ day, readAt }).onConflictDoNothing();
}

/** A day already kept stays as it was read. */
/** How many rows are new: another run may have read the day meanwhile. */
export async function insertOfficialRates(
  tx: Tx,
  rows: (typeof officialRate.$inferInsert)[],
): Promise<number> {
  const added = await tx
    .insert(officialRate)
    .values(rows)
    .onConflictDoNothing()
    .returning({ day: officialRate.day });
  return added.length;
}

/** Two people typing one day wait for each other, so each audit row shows what it replaced. */
export async function lockBankDay(tx: Tx, day: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext('currency.bank_rate'), hashtext(${day}))`,
  );
}

export async function upsertBankRate(tx: Tx, row: typeof bankRate.$inferInsert): Promise<void> {
  const { buy, sell, updatedBy, updatedAt } = row;
  await tx
    .insert(bankRate)
    .values(row)
    .onConflictDoUpdate({
      target: [bankRate.day, bankRate.currency],
      set: { buy, sell, updatedBy, updatedAt },
    });
}
