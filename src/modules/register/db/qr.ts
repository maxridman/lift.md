import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";

import { elevatorQrTag } from "./schema";

/** Data access for QR stickers (service/qr.ts). Register tables only. */
export type QrTagRow = typeof elevatorQrTag.$inferSelect;

export async function insertTag(db: DbExecutor, row: typeof elevatorQrTag.$inferInsert) {
  await db.insert(elevatorQrTag).values(row);
}

export async function selectLiveTag(
  db: DbExecutor,
  elevatorId: string,
  lock = false,
): Promise<QrTagRow | undefined> {
  const query = db
    .select()
    .from(elevatorQrTag)
    .where(and(eq(elevatorQrTag.elevatorId, elevatorId), isNull(elevatorQrTag.revokedAt)));
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function selectTag(db: DbExecutor, id: string, lock = false) {
  const query = db.select().from(elevatorQrTag).where(eq(elevatorQrTag.id, id));
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function selectTagByToken(db: DbExecutor, token: string) {
  const [row] = await db.select().from(elevatorQrTag).where(eq(elevatorQrTag.token, token));
  return row;
}

export async function revokeTag(
  db: DbExecutor,
  id: string,
  set: { revokedAt: Date; revokedReason: string; revokedBy: string },
): Promise<boolean> {
  const rows = await db
    .update(elevatorQrTag)
    .set(set)
    .where(and(eq(elevatorQrTag.id, id), isNull(elevatorQrTag.revokedAt)))
    .returning({ id: elevatorQrTag.id });
  return rows.length > 0;
}

/** Live, unarchived elevators under an active servicing contract on `day` that have no live tag. */
export async function elevatorsWithoutTag(db: DbExecutor, day: string): Promise<string[]> {
  const result = await db.execute<{ id: string }>(sql`
    SELECT DISTINCT e.id
      FROM register.elevator e
      JOIN register.contract_unit u ON u.elevator_id = e.id AND u.cancelled_at IS NULL
                                   AND u.coverage @> ${day}::date
      JOIN register.contract k ON k.id = u.contract_id AND k.kind = 'servicing' AND k.status = 'active'
     WHERE e.archived_at IS NULL AND e.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM register.elevator_qr_tag t
                        WHERE t.elevator_id = e.id AND t.revoked_at IS NULL)
     ORDER BY e.id`);
  return result.rows.map((r) => r.id);
}

export interface LabelRow {
  tagId: string;
  token: string;
  internalCode: string;
  entrance: string | null;
  addressLine: string;
  locality: string;
}

/** Live tags to print, in elevator code order; `limit` caps the sheet. */
export async function selectLabelRows(
  db: DbExecutor,
  filter: { elevatorIds?: string[]; buildingId?: string; unprinted?: boolean; limit: number },
): Promise<LabelRow[]> {
  const result = await db.execute<{
    tag_id: string;
    token: string;
    internal_code: string;
    entrance: string | null;
    address_line: string;
    locality: string;
  }>(sql`
    SELECT t.id AS tag_id, t.token, e.internal_code, e.entrance, b.address_line, b.locality
      FROM register.elevator_qr_tag t
      JOIN register.elevator e ON e.id = t.elevator_id
      JOIN register.building b ON b.id = e.building_id
     WHERE t.revoked_at IS NULL AND e.archived_at IS NULL
       AND ${filter.elevatorIds ? sql`e.id IN ${filter.elevatorIds}` : sql`true`}
       AND ${filter.buildingId ? sql`b.id = ${filter.buildingId}` : sql`true`}
       AND ${filter.unprinted ? sql`t.printed_at IS NULL` : sql`true`}
     ORDER BY e.internal_code
     LIMIT ${filter.limit}`);
  return result.rows.map((r) => ({
    tagId: r.tag_id,
    token: r.token,
    internalCode: r.internal_code,
    entrance: r.entrance,
    addressLine: r.address_line,
    locality: r.locality,
  }));
}

/** Marks live tags printed; returns how many it marked. */
export async function markPrinted(
  db: DbExecutor,
  tagIds: readonly string[],
  at: Date,
): Promise<number> {
  if (tagIds.length === 0) return 0;
  const rows = await db
    .update(elevatorQrTag)
    .set({ printedAt: at })
    .where(and(inArray(elevatorQrTag.id, [...tagIds]), isNull(elevatorQrTag.revokedAt)))
    .returning({ id: elevatorQrTag.id });
  return rows.length;
}
