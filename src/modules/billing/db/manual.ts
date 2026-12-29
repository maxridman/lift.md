import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor, Tx } from "@/platform/db/transaction";

import { manualCharge } from "./schema";

/** Data access for manual charges (M2 phase 9). Callers hold the period key. */

export async function insertManualCharge(db: DbExecutor, row: typeof manualCharge.$inferInsert) {
  await db.insert(manualCharge).values(row);
}

/** Active charges of a month for the given contracts (engine input). */
export async function selectManualCharges(
  db: DbExecutor,
  monthStart: string,
  contractIds: readonly string[],
) {
  if (contractIds.length === 0) return [];
  return db
    .select({
      id: manualCharge.id,
      contractId: manualCharge.contractId,
      elevatorId: manualCharge.elevatorId,
      description: manualCharge.description,
      quantity: manualCharge.quantity,
      unit: manualCharge.unit,
      unitPriceBani: manualCharge.unitPriceBani,
    })
    .from(manualCharge)
    .where(
      and(
        eq(manualCharge.periodMonth, monthStart),
        inArray(manualCharge.contractId, [...contractIds]),
        isNull(manualCharge.removedAt),
      ),
    );
}

export async function selectManualChargeForUpdate(tx: Tx, id: string) {
  const [row] = await tx
    .select({
      id: manualCharge.id,
      contractId: manualCharge.contractId,
      elevatorId: manualCharge.elevatorId,
      periodMonth: manualCharge.periodMonth,
      removedAt: manualCharge.removedAt,
      description: manualCharge.description,
      unitPriceBani: manualCharge.unitPriceBani,
    })
    .from(manualCharge)
    .where(eq(manualCharge.id, id))
    .for("update");
  return row;
}

export async function markManualChargeRemoved(
  db: DbExecutor,
  id: string,
  by: string,
  at: Date,
  reason: string,
) {
  await db
    .update(manualCharge)
    .set({ removedAt: at, removedBy: by, removeReason: reason })
    .where(and(eq(manualCharge.id, id), sql`${manualCharge.removedAt} IS NULL`));
}
