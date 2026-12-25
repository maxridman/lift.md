import { z } from "zod";

import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { QUEUE_LIMIT } from "../schemas";
import {
  selectOngoingIdle,
  selectOpenIdle,
  selectOpenStopsSince,
  selectIdleElevator,
  selectReportedIdle,
  selectRequestedParts,
  selectUnpricedParts,
  selectIdleInRange,
} from "../db/records";

/**
 * What the phone page and the office queues read (M2 phase 4): the
 * elevator's open idle period, the idle periods waiting for the Head of
 * Servicing, and the parts waiting for approval. Elevator labels come from
 * the register (the page combines them); prices only for those who may see
 * them, as in the parts service.
 */
const READ = "servicing.read" satisfies PermissionCode;

export interface OpenIdle {
  id: string;
  from: string;
  reason: string;
  status: "reported" | "confirmed";
  affectsFee: boolean;
}

export async function getOpenIdlePeriod(
  db: DbExecutor,
  ctx: ActorContext,
  input: { elevatorId: string },
): Promise<OpenIdle | null> {
  authorize(ctx, READ);
  const elevatorId = z.uuid().parse(input.elevatorId);
  const row = await selectOpenIdle(db, elevatorId);
  return row
    ? {
        id: row.id,
        from: row.from,
        reason: row.reason,
        status: row.status as OpenIdle["status"],
        affectsFee: row.affects_fee,
      }
    : null;
}

export interface QueuedIdle {
  id: string;
  elevatorId: string;
  from: string;
  /** Return day (exclusive), null while still idle. */
  until: string | null;
  reason: string;
  affectsFee: boolean;
  note: string | null;
  reportedAt: string;
}

/** The elevator of an idle period, for a link to its history; null once deleted. */
export async function getIdleElevator(
  db: DbExecutor,
  ctx: ActorContext,
  input: { idlePeriodId: string },
): Promise<string | null> {
  authorize(ctx, READ);
  return selectIdleElevator(db, z.uuid().parse(input.idlePeriodId));
}

/** Reported idle periods, oldest first (at most 200). */
export async function listReportedIdlePeriods(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<QueuedIdle[]> {
  authorize(ctx, READ);
  const rows = await selectReportedIdle(db, QUEUE_LIMIT);
  return rows.map((r) => ({
    id: r.id,
    elevatorId: r.elevator_id,
    from: r.from,
    until: r.until,
    reason: r.reason,
    affectsFee: r.affects_fee,
    note: r.note,
    reportedAt: r.created_at,
  }));
}

/**
 * Elevators stopped now: confirmed idle periods that have begun and not
 * ended on `today`, longest first (at most 200). The overview links here.
 */
export async function listOngoingIdlePeriods(
  db: DbExecutor,
  ctx: ActorContext,
  input: { today: string },
): Promise<QueuedIdle[]> {
  authorize(ctx, READ);
  const today = z.iso.date().parse(input.today);
  const rows = await selectOngoingIdle(db, today, QUEUE_LIMIT);
  return rows.map((r) => ({
    id: r.id,
    elevatorId: r.elevator_id,
    from: r.from,
    until: r.until,
    reason: r.reason,
    affectsFee: r.affects_fee,
    note: r.note,
    reportedAt: r.created_at,
  }));
}

export interface OpenStop {
  id: string;
  elevatorId: string;
  from: string;
  reportedBy: string;
  /** Users assigned to the lift now, earliest first. */
  assigneeIds: string[];
}

const openStopsSchema = z.object({
  upTo: z.iso.date(),
  /** The last stop of the previous page (keyset): pass it to read the next page. */
  after: z.object({ from: z.iso.date(), id: z.uuid() }).nullish(),
});

/**
 * Confirmed stops with no return day that began on or before `upTo` (the
 * Telegram reminders, M5 phase 9), oldest first, 200 a page.
 */
export async function listOpenStops(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof openStopsSchema>,
): Promise<OpenStop[]> {
  authorize(ctx, READ);
  const { upTo, after } = openStopsSchema.parse(input);
  const rows = await selectOpenStopsSince(db, upTo, QUEUE_LIMIT, after ?? null);
  return rows.map((r) => ({
    id: r.id,
    elevatorId: r.elevator_id,
    from: r.from,
    reportedBy: r.reported_by,
    assigneeIds: r.assignees,
  }));
}

export interface QueuedPart {
  id: string;
  elevatorId: string;
  installedOn: string;
  partName: string;
  partCode: string | null;
  quantity: string;
  unit: string;
  /** Null when not set, or hidden from this actor. */
  unitPriceBani: bigint | null;
  billable: boolean;
  requestedAt: string;
}

/**
 * Approved billable parts still waiting for a price (CRM revision 1, remark
 * 2), oldest first (at most 200): the accountant prices them before the month closes.
 */
export async function listUnpricedParts(db: DbExecutor, ctx: ActorContext): Promise<QueuedPart[]> {
  authorize(ctx, READ);
  const rows = await selectUnpricedParts(db, QUEUE_LIMIT);
  return rows.map((r) => ({ ...r, unitPriceBani: null, requestedAt: r.createdAt.toISOString() }));
}

/** Requested parts, oldest first (at most 200). */
export async function listRequestedParts(db: DbExecutor, ctx: ActorContext): Promise<QueuedPart[]> {
  authorize(ctx, READ);
  const seesPrices = can(ctx, "billing.read") || can(ctx, "servicing.parts.approve");
  const rows = await selectRequestedParts(db, QUEUE_LIMIT);
  return rows.map((r) => ({
    ...r,
    unitPriceBani: seesPrices ? r.unitPriceBani : null,
    requestedAt: r.createdAt.toISOString(),
  }));
}

/** The most stops one month of the Elevator Board reads (600+ elevators, a few stops each). */
export const BOARD_STOP_LIMIT = 5000;

export interface MonthStop extends QueuedIdle {
  status: "reported" | "confirmed";
}

const boardMonthSchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) });

/**
 * Live stops (reported or confirmed) that touch a calendar month, for the
 * Elevator Board (ADR-077): by elevator, then start; at most BOARD_STOP_LIMIT.
 */
export async function listIdlePeriodsInMonth(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof boardMonthSchema>,
): Promise<MonthStop[]> {
  authorize(ctx, READ);
  const { month } = boardMonthSchema.parse(input);
  const [y, m] = month.split("-").map(Number) as [number, number];
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  const rows = await selectIdleInRange(db, `${month}-01`, next, BOARD_STOP_LIMIT);
  return rows.map((r) => ({
    id: r.id,
    elevatorId: r.elevator_id,
    from: r.from,
    until: r.until,
    reason: r.reason,
    affectsFee: r.affects_fee,
    note: r.note,
    reportedAt: r.created_at,
    status: r.status,
  }));
}
