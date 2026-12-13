import { and, eq, gte, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { billingPeriod, vatRule } from "./schema";

/** Data access for the billing module's own tables. Services authorize first. */

export interface VatRuleRow {
  id: string;
  buildingType: string;
  lineKind: string;
  treatment: string;
  rateBp: number;
  efacturaVatCode: string | null;
  legalBasis: string;
  from: string;
  /** Last day the rule applies, or null while open-ended. */
  until: string | null;
}

const ruleColumns = {
  id: vatRule.id,
  buildingType: vatRule.buildingType,
  lineKind: vatRule.lineKind,
  treatment: vatRule.treatment,
  rateBp: vatRule.rateBp,
  efacturaVatCode: vatRule.efacturaVatCode,
  legalBasis: vatRule.legalBasis,
  from: sql<string>`lower(${vatRule.effective})::text`,
  until: sql<string | null>`(upper(${vatRule.effective}) - 1)::text`,
};

export async function selectVatRules(db: DbExecutor): Promise<VatRuleRow[]> {
  return db
    .select(ruleColumns)
    .from(vatRule)
    .orderBy(vatRule.buildingType, vatRule.lineKind, sql`lower(${vatRule.effective})`);
}

/** The open-ended rule for a building type and line kind, locked for update. */
export async function selectOpenVatRule(
  db: DbExecutor,
  buildingType: string,
  lineKind: string,
): Promise<VatRuleRow | undefined> {
  const [row] = await db
    .select(ruleColumns)
    .from(vatRule)
    .where(
      and(
        eq(vatRule.buildingType, buildingType),
        eq(vatRule.lineKind, lineKind),
        sql`upper_inf(${vatRule.effective})`,
      ),
    )
    .for("update");
  return row;
}

/** Ends a rule the day before `until` (exclusive upper bound). */
export async function endVatRule(db: DbExecutor, id: string, until: string): Promise<void> {
  await db
    .update(vatRule)
    .set({ effective: sql`daterange(lower(${vatRule.effective}), ${until}::date, '[)')` })
    .where(eq(vatRule.id, id));
}

export async function insertVatRule(
  db: DbExecutor,
  row: Omit<typeof vatRule.$inferInsert, "effective" | "createdAt"> & { from: string },
): Promise<void> {
  const { from, ...rest } = row;
  await db
    .insert(vatRule)
    .values({ ...rest, effective: sql`daterange(${from}::date, NULL, '[)')` });
}

/**
 * The period lock key (two-int form: namespace, key). Edits that depend on
 * open months take it shared; closing, reopening and generating a month take
 * it exclusive, first, before anything else (phases 6 and 9). One key for all
 * months: closes are rare and short, and a change runs forward from its
 * month, so it must see every later month too.
 */
export const PERIOD_LOCK_SQL = sql`hashtext('billing'), hashtext('billing.period')`;

/**
 * True when the month starting `month` (YYYY-MM-01) or any later month is
 * closed. Takes the shared period lock first, so the answer holds until the
 * caller's transaction ends. Needs READ COMMITTED (the default): a fixed
 * snapshot could predate the lock wait and read a stale status.
 */
export async function selectClosedFrom(tx: Tx, month: string): Promise<boolean> {
  const { rows } = await tx.execute<{ iso: string }>(
    sql`SELECT pg_advisory_xact_lock_shared(${PERIOD_LOCK_SQL}), current_setting('transaction_isolation') AS iso`,
  );
  if (rows[0]?.iso !== "read committed") {
    throw new Error(`the period lock needs READ COMMITTED, not ${rows[0]?.iso}`);
  }
  const [row] = await tx
    .select({ month: billingPeriod.month })
    .from(billingPeriod)
    .where(and(gte(billingPeriod.month, month), eq(billingPeriod.status, "closed")))
    .limit(1);
  return row !== undefined;
}

/** The rule for a building type and line kind on a day, if one is set. */
export async function selectVatRuleOn(
  db: DbExecutor,
  buildingType: string,
  lineKind: string,
  day: string,
): Promise<VatRuleRow | undefined> {
  const [row] = await db
    .select(ruleColumns)
    .from(vatRule)
    .where(
      and(
        eq(vatRule.buildingType, buildingType),
        eq(vatRule.lineKind, lineKind),
        sql`${vatRule.effective} @> ${day}::date`,
      ),
    );
  return row;
}
