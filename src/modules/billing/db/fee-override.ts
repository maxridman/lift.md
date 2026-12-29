import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { feeOverride } from "./schema";

/** Data access for amounts set by hand (ADR-104). Callers hold the period key. */

export async function insertFeeOverride(db: DbExecutor, row: typeof feeOverride.$inferInsert) {
  await db.insert(feeOverride).values(row);
}

/** Active amounts of a month for the given contracts (engine input). */
export async function selectFeeOverrides(
  db: DbExecutor,
  monthStart: string,
  contractIds: readonly string[],
) {
  if (contractIds.length === 0) return [];
  return db
    .select({
      id: feeOverride.id,
      contractId: feeOverride.contractId,
      contractUnitId: feeOverride.contractUnitId,
      amountBani: feeOverride.amountBani,
    })
    .from(feeOverride)
    .where(
      and(
        eq(feeOverride.periodMonth, monthStart),
        inArray(feeOverride.contractId, [...contractIds]),
        isNull(feeOverride.removedAt),
      ),
    );
}

/** The unit's active amount in the month, removed; undefined when there was none. */
export async function removeFeeOverride(
  tx: Tx,
  key: { contractUnitId: string; monthStart: string },
  removal: { by: string; at: Date; reason: string },
): Promise<{ id: string; amountBani: bigint } | undefined> {
  const [row] = await tx
    .update(feeOverride)
    .set({ removedAt: removal.at, removedBy: removal.by, removeReason: removal.reason })
    .where(
      and(
        eq(feeOverride.contractUnitId, key.contractUnitId),
        eq(feeOverride.periodMonth, key.monthStart),
        isNull(feeOverride.removedAt),
      ),
    )
    .returning({ id: feeOverride.id, amountBani: feeOverride.amountBani });
  return row;
}

/**
 * Removes the active amounts that the statements' versions in force were not
 * computed with: they were set for a correction whose draft is being deleted.
 */
export async function removeCorrectionOverrides(
  tx: Tx,
  statementIds: readonly string[],
  removal: { by: string; at: Date; reason: string },
): Promise<void> {
  if (statementIds.length === 0) return;
  const ids = sql.join(
    statementIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  await tx.execute(sql`
    UPDATE billing.fee_override o
       SET removed_at = ${removal.at.toISOString()}::timestamptz, removed_by = ${removal.by}::uuid,
           remove_reason = ${removal.reason}
      FROM billing.statement s
      JOIN billing.statement_version v ON v.id = s.live_version_id
     WHERE s.id IN (${ids}) AND o.contract_id = s.contract_id
       AND o.period_month = s.period_month AND o.removed_at IS NULL
       -- Only this act's elevators: the contract's other addresses keep theirs (ADR-115).
       AND EXISTS (
         SELECT 1 FROM billing.statement_version x, jsonb_array_elements(x.snapshot->'units') u
          WHERE x.statement_id = s.id AND u->>'contractUnitId' = o.contract_unit_id::text)
       AND NOT EXISTS (
         SELECT 1 FROM jsonb_array_elements(coalesce(v.snapshot->'feeOverrides', '[]'::jsonb)) f
          WHERE f->>'id' = o.id::text)`);
}
