import { and, desc, eq, inArray, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { delivery } from "./schema";

export type DeliveryRow = typeof delivery.$inferSelect;
export type NewDelivery = typeof delivery.$inferInsert;

export async function insertDelivery(tx: DbExecutor, row: NewDelivery): Promise<void> {
  await tx.insert(delivery).values(row);
}

/** Locks the row for the sending transaction, so two workers never send it twice. */
export async function lockDelivery(tx: DbExecutor, id: string): Promise<DeliveryRow | undefined> {
  const [row] = await tx.select().from(delivery).where(eq(delivery.id, id)).for("update");
  return row;
}

export async function markSent(tx: DbExecutor, id: string): Promise<void> {
  await tx
    .update(delivery)
    .set({
      status: "sent",
      sentAt: sql`now()`,
      attempts: sql`${delivery.attempts} + 1`,
      lastError: null,
      secretCiphertext: null,
      secretNonce: null,
      secretKeyVersion: null,
    })
    .where(eq(delivery.id, id));
}

/** Records a failed attempt; `final` gives up and wipes the secret. Returns the attempt count. */
export async function markAttemptFailed(
  tx: DbExecutor,
  id: string,
  error: string,
  final: boolean,
): Promise<number | undefined> {
  const [row] = await tx
    .update(delivery)
    .set({
      attempts: sql`${delivery.attempts} + 1`,
      lastError: error,
      ...(final
        ? { status: "failed", secretCiphertext: null, secretNonce: null, secretKeyVersion: null }
        : {}),
    })
    .where(sql`${delivery.id} = ${id} AND ${delivery.status} = 'queued'`)
    .returning({ attempts: delivery.attempts });
  return row?.attempts;
}

/** Gives up one queued delivery that is too old to be useful (a late sign-in code) and wipes its secret. */
export async function expireDelivery(tx: DbExecutor, id: string): Promise<void> {
  await tx
    .update(delivery)
    .set({
      status: "failed",
      lastError: "expired before it was sent",
      secretCiphertext: null,
      secretNonce: null,
      secretKeyVersion: null,
    })
    .where(sql`${delivery.id} = ${id} AND ${delivery.status} = 'queued'`);
}

/** Gives up queued deliveries older than `hours` (a lost or dead-lettered job) and wipes their secret. */
export async function expireQueued(tx: DbExecutor, hours: number): Promise<string[]> {
  const rows = await tx
    .update(delivery)
    .set({
      status: "failed",
      lastError: "expired before it was sent",
      secretCiphertext: null,
      secretNonce: null,
      secretKeyVersion: null,
    })
    .where(
      sql`${delivery.status} = 'queued' AND ${delivery.createdAt} < now() - make_interval(hours => ${hours})`,
    )
    .returning({ id: delivery.id });
  return rows.map((row) => row.id);
}

/** Document deliveries about some objects, newest first (at most 1000). */
export async function selectDeliveries(
  db: DbExecutor,
  f: { templates: readonly string[]; relatedType: string; relatedIds: readonly string[] },
): Promise<DeliveryRow[]> {
  return db
    .select()
    .from(delivery)
    .where(
      and(
        inArray(delivery.template, [...f.templates]),
        eq(delivery.relatedType, f.relatedType),
        inArray(delivery.relatedId, [...f.relatedIds]),
      ),
    )
    .orderBy(desc(delivery.createdAt))
    .limit(1000);
}
