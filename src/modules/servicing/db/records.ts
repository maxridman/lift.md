import { and, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";
import { NotFound } from "@/platform/problem";

import { idlePeriod, serviceLogEntry, serviceLogFile, sparePartCharge } from "./schema";

/** Data access for idle periods, spare parts and the service log. Services authorize first. */

const idleColumns = {
  id: idlePeriod.id,
  elevatorId: idlePeriod.elevatorId,
  from: sql<string>`lower(${idlePeriod.period})::text`,
  until: sql<string | null>`upper(${idlePeriod.period})::text`,
  reason: idlePeriod.reason,
  affectsFee: idlePeriod.affectsFee,
  status: idlePeriod.status,
  note: idlePeriod.note,
};
export interface IdleRow {
  id: string;
  elevatorId: string;
  from: string;
  /** Return-to-service day (exclusive upper bound), null while idle. */
  until: string | null;
  reason: string;
  affectsFee: boolean;
  status: string;
  note: string | null;
}

const rangeOf = (from: string, until: string | null | undefined) =>
  sql`daterange(${from}::date, ${until ?? null}::date, '[)')`;

export async function insertIdlePeriod(
  db: DbExecutor,
  row: Omit<typeof idlePeriod.$inferInsert, "period"> & { from: string; until?: string | null },
): Promise<void> {
  const { from, until, ...rest } = row;
  await db.insert(idlePeriod).values({ ...rest, period: rangeOf(from, until) });
}

/** A live idle period, locked for update. */
export async function selectIdlePeriod(db: DbExecutor, id: string): Promise<IdleRow | undefined> {
  const [row] = await db
    .select(idleColumns)
    .from(idlePeriod)
    .where(and(eq(idlePeriod.id, id), isNull(idlePeriod.deletedAt)))
    .for("update");
  return row as IdleRow | undefined;
}

export async function updateIdlePeriod(
  db: DbExecutor,
  id: string,
  set: Partial<typeof idlePeriod.$inferInsert> & { until?: string },
): Promise<void> {
  const { until, ...rest } = set;
  await db
    .update(idlePeriod)
    .set({
      ...rest,
      ...(until
        ? { period: sql`daterange(lower(${idlePeriod.period}), ${until}::date, '[)')` }
        : {}),
      updatedAt: sql`now()`,
    })
    .where(eq(idlePeriod.id, id));
}

export async function insertSparePart(
  db: DbExecutor,
  row: typeof sparePartCharge.$inferInsert,
): Promise<void> {
  await db.insert(sparePartCharge).values(row);
}

export async function selectSparePart(db: DbExecutor, id: string) {
  const [row] = await db
    .select()
    .from(sparePartCharge)
    .where(and(eq(sparePartCharge.id, id), isNull(sparePartCharge.deletedAt)))
    .for("update");
  return row;
}

export async function updateSparePart(
  db: DbExecutor,
  id: string,
  set: Partial<typeof sparePartCharge.$inferInsert>,
): Promise<void> {
  await db
    .update(sparePartCharge)
    .set({ ...set, updatedAt: sql`now()` })
    .where(eq(sparePartCharge.id, id));
}

export async function insertLogEntry(
  db: DbExecutor,
  row: typeof serviceLogEntry.$inferInsert,
): Promise<void> {
  await db.insert(serviceLogEntry).values(row);
}

export async function insertLogFiles(
  db: DbExecutor,
  entryId: string,
  fileIds: readonly string[],
): Promise<void> {
  if (fileIds.length === 0) return;
  await db
    .insert(serviceLogFile)
    .values(fileIds.map((fileId, position) => ({ entryId, fileId, position })));
}

/** Confirmed, fee-affecting idle periods overlapping [start, end). */
export async function selectBillableIdle(
  db: DbExecutor,
  elevatorIds: string[],
  start: string,
  end: string,
) {
  if (elevatorIds.length === 0) return [];
  return db
    .select({
      id: idlePeriod.id,
      elevatorId: idlePeriod.elevatorId,
      from: sql<string>`lower(${idlePeriod.period})::text`,
      until: sql<string | null>`upper(${idlePeriod.period})::text`,
      reason: idlePeriod.reason,
    })
    .from(idlePeriod)
    .where(
      and(
        inArray(idlePeriod.elevatorId, elevatorIds),
        isNull(idlePeriod.deletedAt),
        eq(idlePeriod.status, "confirmed"),
        eq(idlePeriod.affectsFee, true),
        sql`${idlePeriod.period} && daterange(${start}::date, ${end}::date, '[)')`,
      ),
    )
    .orderBy(idlePeriod.elevatorId, sql`lower(${idlePeriod.period})`);
}

/** Approved billable parts billed in the month (bill_in_month, else the install month). */
export async function selectBillableParts(
  db: DbExecutor,
  elevatorIds: string[],
  month: string,
  nextMonth: string,
) {
  if (elevatorIds.length === 0) return [];
  return db
    .select({
      id: sparePartCharge.id,
      elevatorId: sparePartCharge.elevatorId,
      installedOn: sparePartCharge.installedOn,
      partName: sparePartCharge.partName,
      partCode: sparePartCharge.partCode,
      quantity: sparePartCharge.quantity,
      unit: sparePartCharge.unit,
      unitPriceBani: sql<bigint>`${sparePartCharge.unitPriceBani}`.mapWith((v) => BigInt(v)),
    })
    .from(sparePartCharge)
    .where(
      and(
        inArray(sparePartCharge.elevatorId, elevatorIds),
        isNull(sparePartCharge.deletedAt),
        eq(sparePartCharge.status, "approved"),
        eq(sparePartCharge.billable, true),
        sql`(${sparePartCharge.billInMonth} = ${month}::date OR (${sparePartCharge.billInMonth} IS NULL AND ${sparePartCharge.installedOn} >= ${month}::date AND ${sparePartCharge.installedOn} < ${nextMonth}::date))`,
      ),
    )
    .orderBy(sparePartCharge.elevatorId, sparePartCharge.installedOn, sparePartCharge.id);
}

export interface HistoryRow {
  kind: "log" | "idle" | "part";
  id: string;
  at: string;
  /** log: entry kind; idle: reason; part: part name. */
  title: string;
  body: string | null;
  status: string | null;
  until: string | null;
}

/** Log entries, idle periods and parts of one elevator, newest first, keyset paged on (at, id). */
export async function selectHistory(
  db: DbExecutor,
  elevatorId: string,
  limit: number,
  after: { at: string; id: string } | null,
): Promise<HistoryRow[]> {
  const page = after
    ? sql`WHERE (h.at, h.id) < (${after.at}::timestamptz, ${after.id}::uuid)`
    : sql``;
  const { rows } = await db.execute<Record<string, unknown>>(sql`
    SELECT kind, id, to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at,
           title, body, status, until
    FROM (
      SELECT 'log' AS kind, id, occurred_at AS at, kind AS title, body, NULL::text AS status,
             NULL::text AS until
        FROM servicing.service_log_entry WHERE elevator_id = ${elevatorId} AND deleted_at IS NULL
      UNION ALL
      -- Day-only records sit at midnight in Chisinau, whatever the session time zone.
      SELECT 'idle', id, lower(period)::timestamp AT TIME ZONE 'Europe/Chisinau', reason, note,
             status, upper(period)::text
        FROM servicing.idle_period WHERE elevator_id = ${elevatorId} AND deleted_at IS NULL
      UNION ALL
      SELECT 'part', id, installed_on::timestamp AT TIME ZONE 'Europe/Chisinau', part_name,
             trim_scale(quantity)::text || ' ' || unit, status, NULL
        FROM servicing.spare_part_charge WHERE elevator_id = ${elevatorId} AND deleted_at IS NULL
    ) h
    ${page}
    ORDER BY h.at DESC, h.id DESC
    LIMIT ${limit}`);
  return rows as unknown as HistoryRow[];
}

/** The elevators of the idle period and part a log entry links to (live rows only). */
export async function selectLinkedElevators(
  db: DbExecutor,
  idlePeriodId: string | null | undefined,
  sparePartId: string | null | undefined,
): Promise<string[]> {
  const out: string[] = [];
  if (idlePeriodId) {
    const [row] = await db
      .select({ elevatorId: idlePeriod.elevatorId })
      .from(idlePeriod)
      .where(and(eq(idlePeriod.id, idlePeriodId), isNull(idlePeriod.deletedAt)));
    if (!row) throw new NotFound();
    out.push(row.elevatorId);
  }
  if (sparePartId) {
    const [row] = await db
      .select({ elevatorId: sparePartCharge.elevatorId })
      .from(sparePartCharge)
      .where(and(eq(sparePartCharge.id, sparePartId), isNull(sparePartCharge.deletedAt)));
    if (!row) throw new NotFound();
    out.push(row.elevatorId);
  }
  return out;
}
