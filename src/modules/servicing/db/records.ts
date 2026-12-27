import { and, isNotNull, eq, inArray, isNull, sql } from "drizzle-orm";

import type { DbExecutor } from "@/platform/db/transaction";
import { NotFound } from "@/platform/problem";

import {
  idlePeriod,
  serviceLogEntry,
  serviceLogFile,
  sparePartCharge,
  sparePartFile,
} from "./schema";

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
  reportedBy: idlePeriod.reportedBy,
};
export interface IdleRow {
  id: string;
  elevatorId: string;
  from: string;
  /** Return-to-service day (exclusive upper bound), null while idle. */
  until: string | null;
  reason: string;
  /** Who reported the stop. */
  reportedBy: string;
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
export async function selectIdleElevator(db: DbExecutor, id: string): Promise<string | null> {
  const [row] = await db
    .select({ elevatorId: idlePeriod.elevatorId })
    .from(idlePeriod)
    .where(and(eq(idlePeriod.id, id), isNull(idlePeriod.deletedAt)));
  return row?.elevatorId ?? null;
}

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
      billInMonth: sparePartCharge.billInMonth,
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
        // A part approved without a price bills once the accountant prices it.
        isNotNull(sparePartCharge.unitPriceBani),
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

/** The elevator's idle period that is still open (no return day), if any. */
export async function selectOpenIdle(db: DbExecutor, elevatorId: string) {
  const { rows } = await db.execute<{
    id: string;
    from: string;
    reason: string;
    status: string;
    affects_fee: boolean;
  }>(sql`
    SELECT id, lower(period)::text AS from, reason, status, affects_fee
      FROM servicing.idle_period
     WHERE elevator_id = ${elevatorId} AND upper_inf(period)
       AND deleted_at IS NULL AND status <> 'rejected'`);
  return rows[0];
}

/** Every lift whose live idle period covers the day (stopped that day), for the map (ADR-071). */
export async function selectStoppedElevatorIds(db: DbExecutor, day: string): Promise<string[]> {
  const { rows } = await db.execute<{ elevator_id: string }>(sql`
    SELECT DISTINCT elevator_id
      FROM servicing.idle_period
     WHERE period @> ${day}::date AND deleted_at IS NULL AND status <> 'rejected'`);
  return rows.map((r) => r.elevator_id);
}

/** Idle periods waiting for the Head of Servicing, oldest report first. */
export async function selectReportedIdle(db: DbExecutor, limit: number) {
  const { rows } = await db.execute<{
    id: string;
    elevator_id: string;
    from: string;
    until: string | null;
    reason: string;
    affects_fee: boolean;
    note: string | null;
    created_at: string;
  }>(sql`
    SELECT id, elevator_id, lower(period)::text AS from, upper(period)::text AS until, reason,
           affects_fee, note, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
      FROM servicing.idle_period
     WHERE status = 'reported' AND deleted_at IS NULL
     ORDER BY created_at, id
     LIMIT ${limit}`);
  return rows;
}

/**
 * Live stops (reported or confirmed, not deleted) that touch [first, next):
 * one calendar month for the Elevator Board (ADR-077), by elevator then start.
 */
export async function selectIdleInRange(
  db: DbExecutor,
  first: string,
  next: string,
  limit: number,
) {
  const { rows } = await db.execute<{
    id: string;
    elevator_id: string;
    from: string;
    until: string | null;
    reason: string;
    affects_fee: boolean;
    status: "reported" | "confirmed";
    note: string | null;
    created_at: string;
  }>(sql`
    SELECT id, elevator_id, lower(period)::text AS from, upper(period)::text AS until, reason,
           affects_fee, status, note,
           to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
      FROM servicing.idle_period
     WHERE status <> 'rejected' AND deleted_at IS NULL
       AND period && daterange(${first}::date, ${next}::date)
     ORDER BY elevator_id, lower(period), id
     LIMIT ${limit}`);
  return rows;
}

/** Confirmed stops that have begun and not ended on `today`, longest first. */
export async function selectOngoingIdle(db: DbExecutor, today: string, limit: number) {
  const { rows } = await db.execute<{
    id: string;
    elevator_id: string;
    from: string;
    until: string | null;
    reason: string;
    affects_fee: boolean;
    note: string | null;
    created_at: string;
  }>(sql`
    SELECT id, elevator_id, lower(period)::text AS from, upper(period)::text AS until, reason,
           affects_fee, note, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS created_at
      FROM servicing.idle_period
     WHERE status = 'confirmed' AND deleted_at IS NULL
       AND lower(period) <= ${today}::date
       AND (upper(period) IS NULL OR upper(period) > ${today}::date)
     ORDER BY lower(period), id
     LIMIT ${limit}`);
  return rows;
}

/** Parts waiting for approval, oldest request first. */
export async function selectRequestedParts(db: DbExecutor, limit: number) {
  return db
    .select({
      id: sparePartCharge.id,
      elevatorId: sparePartCharge.elevatorId,
      installedOn: sparePartCharge.installedOn,
      partName: sparePartCharge.partName,
      partCode: sparePartCharge.partCode,
      quantity: sql<string>`trim_scale(${sparePartCharge.quantity})::text`,
      unit: sparePartCharge.unit,
      unitPriceBani: sparePartCharge.unitPriceBani,
      billable: sparePartCharge.billable,
      createdAt: sparePartCharge.createdAt,
    })
    .from(sparePartCharge)
    .where(and(eq(sparePartCharge.status, "requested"), isNull(sparePartCharge.deletedAt)))
    .orderBy(sparePartCharge.createdAt, sparePartCharge.id)
    .limit(limit);
}

/** Approved billable parts still waiting for a price (CRM revision 1, remark 2), oldest first. */
export async function selectUnpricedParts(db: DbExecutor, limit: number) {
  return db
    .select({
      id: sparePartCharge.id,
      elevatorId: sparePartCharge.elevatorId,
      installedOn: sparePartCharge.installedOn,
      partName: sparePartCharge.partName,
      partCode: sparePartCharge.partCode,
      quantity: sql<string>`trim_scale(${sparePartCharge.quantity})::text`,
      unit: sparePartCharge.unit,
      unitPriceBani: sparePartCharge.unitPriceBani,
      billable: sparePartCharge.billable,
      createdAt: sparePartCharge.createdAt,
    })
    .from(sparePartCharge)
    .where(
      and(
        eq(sparePartCharge.status, "approved"),
        eq(sparePartCharge.billable, true),
        isNull(sparePartCharge.unitPriceBani),
        isNull(sparePartCharge.deletedAt),
      ),
    )
    .orderBy(sparePartCharge.createdAt, sparePartCharge.id)
    .limit(limit);
}

export async function insertPartFiles(
  db: DbExecutor,
  sparePartId: string,
  fileIds: readonly string[],
  firstPosition = 0,
): Promise<void> {
  if (fileIds.length === 0) return;
  await db
    .insert(sparePartFile)
    .values(fileIds.map((fileId, i) => ({ sparePartId, fileId, position: firstPosition + i })));
}

/** The files of the given parts, in their order. */
export async function selectPartFiles(db: DbExecutor, sparePartIds: readonly string[]) {
  if (sparePartIds.length === 0) return [];
  return db
    .select({ sparePartId: sparePartFile.sparePartId, fileId: sparePartFile.fileId })
    .from(sparePartFile)
    .where(inArray(sparePartFile.sparePartId, [...sparePartIds]))
    .orderBy(sparePartFile.sparePartId, sparePartFile.position);
}

/** Which of these files some part already holds. */
export async function selectLinkedPartFiles(db: DbExecutor, fileIds: readonly string[]) {
  if (fileIds.length === 0) return [];
  const rows = await db
    .select({ fileId: sparePartFile.fileId })
    .from(sparePartFile)
    .where(inArray(sparePartFile.fileId, [...fileIds]));
  return rows.map((r) => r.fileId);
}

/** Which of these files some log entry already holds. */
export async function selectLinkedLogFiles(db: DbExecutor, fileIds: readonly string[]) {
  if (fileIds.length === 0) return [];
  const rows = await db
    .select({ fileId: serviceLogFile.fileId })
    .from(serviceLogFile)
    .where(inArray(serviceLogFile.fileId, [...fileIds]));
  return rows.map((r) => r.fileId);
}

/** The files of the given log entries, in their order. */
export async function selectLogFiles(db: DbExecutor, entryIds: readonly string[]) {
  if (entryIds.length === 0) return [];
  return db
    .select({ entryId: serviceLogFile.entryId, fileId: serviceLogFile.fileId })
    .from(serviceLogFile)
    .where(inArray(serviceLogFile.entryId, [...entryIds]))
    .orderBy(serviceLogFile.entryId, serviceLogFile.position);
}

/**
 * Open servicing work that blocks closing a month (docs/ARCHITECTURE.md
 * section 5.6, step 1): reported idle periods overlapping [start, end),
 * requested billable parts installed in it, and confirmed periods still open.
 */
export async function countMonthOpenItems(db: DbExecutor, start: string, end: string) {
  const result = await db.execute<{
    reported: number;
    open_ended: number;
    parts: number;
    unpriced: number;
  }>(sql`
    SELECT
      (SELECT count(*)::int FROM servicing.idle_period
        WHERE deleted_at IS NULL AND status = 'reported'
          AND period && daterange(${start}::date, ${end}::date, '[)')) AS reported,
      (SELECT count(*)::int FROM servicing.idle_period
        WHERE deleted_at IS NULL AND status = 'confirmed' AND affects_fee AND upper_inf(period)
          AND lower(period) < ${end}::date) AS open_ended,
      (SELECT count(*)::int FROM servicing.spare_part_charge
        WHERE deleted_at IS NULL AND status = 'requested' AND billable
          AND installed_on >= ${start}::date AND installed_on < ${end}::date) AS parts,
      (SELECT count(*)::int FROM servicing.spare_part_charge
        WHERE deleted_at IS NULL AND status = 'approved' AND billable AND unit_price_bani IS NULL
          AND installed_on < ${end}::date) AS unpriced`);
  const row = result.rows[0]!;
  return {
    reportedIdle: Number(row.reported),
    openEndedIdle: Number(row.open_ended),
    requestedParts: Number(row.parts),
    unpricedParts: Number(row.unpriced),
  };
}

/** Which of the elevators have a stop or a part of [start, end) still to decide or price. */
export async function selectElevatorsWithOpenItems(
  db: DbExecutor,
  elevatorIds: readonly string[],
  start: string,
  end: string,
): Promise<string[]> {
  if (elevatorIds.length === 0) return [];
  const ids = sql.join(
    elevatorIds.map((id) => sql`${id}::uuid`),
    sql`, `,
  );
  const { rows } = await db.execute<{ elevator_id: string }>(sql`
    SELECT elevator_id FROM servicing.idle_period
     WHERE elevator_id IN (${ids}) AND deleted_at IS NULL AND status = 'reported'
       AND period && daterange(${start}::date, ${end}::date, '[)')
    UNION
    SELECT elevator_id FROM servicing.spare_part_charge
     WHERE elevator_id IN (${ids}) AND deleted_at IS NULL AND billable
       AND installed_on >= ${start}::date AND installed_on < ${end}::date
       AND (status = 'requested' OR (status = 'approved' AND unit_price_bani IS NULL))`);
  return rows.map((r) => r.elevator_id);
}

/**
 * Confirmed stops still open (no return day) that began on or before `upTo`,
 * with who reported each and who is assigned to its lift now (M5 phase 9).
 */
export async function selectOpenStopsSince(
  db: DbExecutor,
  upTo: string,
  limit: number,
  after: { from: string; id: string } | null,
) {
  const { rows } = await db.execute<{
    id: string;
    elevator_id: string;
    from: string;
    reported_by: string;
    assignees: string[];
  }>(sql`
    SELECT p.id, p.elevator_id, lower(p.period)::text AS from, p.reported_by,
           coalesce(array_agg(a.user_id ORDER BY a.assigned_at)
                      FILTER (WHERE a.user_id IS NOT NULL), '{}') AS assignees
      FROM servicing.idle_period p
      LEFT JOIN servicing.elevator_assignment a
        ON a.elevator_id = p.elevator_id AND a.unassigned_at IS NULL
     WHERE p.status = 'confirmed' AND p.deleted_at IS NULL
       AND upper(p.period) IS NULL
       AND lower(p.period) <= ${upTo}::date
       AND (${after === null} OR (lower(p.period), p.id) > (${after?.from ?? null}::date, ${after?.id ?? null}::uuid))
     GROUP BY p.id
     ORDER BY lower(p.period), p.id
     LIMIT ${limit}`);
  return rows;
}

/** A live log entry, locked for an update (bot v2: a Telegram note the office may take back). */
export async function lockLogEntry(db: DbExecutor, id: string) {
  const [row] = await db
    .select({
      id: serviceLogEntry.id,
      elevatorId: serviceLogEntry.elevatorId,
      kind: serviceLogEntry.kind,
      source: serviceLogEntry.source,
    })
    .from(serviceLogEntry)
    .where(and(eq(serviceLogEntry.id, id), isNull(serviceLogEntry.deletedAt)))
    .for("update");
  return row;
}

export async function softDeleteLogEntry(db: DbExecutor, id: string, at: Date): Promise<void> {
  await db
    .update(serviceLogEntry)
    .set({ deletedAt: at, updatedAt: at })
    .where(eq(serviceLogEntry.id, id));
}

/** The next free position among an entry's files. */
export async function nextLogFilePosition(db: DbExecutor, entryId: string): Promise<number> {
  const rows = await db
    .select({ position: serviceLogFile.position })
    .from(serviceLogFile)
    .where(eq(serviceLogFile.entryId, entryId));
  return rows.reduce((max, r) => Math.max(max, r.position + 1), 0);
}

export async function appendLogFiles(
  db: DbExecutor,
  entryId: string,
  fileIds: readonly string[],
  from: number,
): Promise<void> {
  if (fileIds.length === 0) return;
  await db
    .insert(serviceLogFile)
    .values(fileIds.map((fileId, i) => ({ entryId, fileId, position: from + i })));
}
