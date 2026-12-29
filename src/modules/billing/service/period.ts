import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type CoveredContract, quarterlyContractOn } from "@/modules/register";
import { getElevatorsWithOpenItems } from "@/modules/servicing";
import { type ActorContext, authorize } from "@/platform/actor";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound } from "@/platform/problem";

import { actKey } from "../act-key";
import { type CloseBlockers, closeBlocked } from "../close-blockers";
import {
  closePeriodRow,
  reopenPeriodRow,
  selectBilledActs,
  selectCloseBlockers,
  selectContractActs,
} from "../db/period";
import { lockPeriodsExclusive, selectPeriod, selectPeriodStatus } from "../db/statements";
import { quarterMonths } from "../periods";
import { closePeriodSchema, reopenPeriodSchema } from "../schemas";
import { listDueContracts } from "./due-contracts";
import { actingUser } from "./generate";
import { isLockedFrom } from "./vat-rules";

const CLOSE = "billing.period.close" as const;
const REOPEN = "billing.period.reopen" as const;

export const PERIOD_CLOSED = "billing.period.closed.v1";
export const PERIOD_REOPENED = "billing.period.reopened.v1";

/**
 * Closes a generated month (ADR-025): from now on servicing and register
 * changes dated in it, and approvals, are refused with `period_locked`.
 * Allowed only when every contract due in it has a statement, no draft or
 * flagged statement is left and every live statement and invoice was sent (e-Factura upload or manual export).
 */
export async function closePeriod(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof closePeriodSchema>,
  deps: { now?: () => Date } = {},
): Promise<{ month: string }> {
  authorize(ctx, CLOSE);
  const { month } = closePeriodSchema.parse(input);
  const by = actingUser(ctx, CLOSE);
  const now = (deps.now ?? (() => new Date()))();
  const start = `${month}-01`;
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const status = await selectPeriodStatus(tx, start);
    if (status === undefined) throw new NotFound();
    if (status === "closed") throw new Conflict("already_closed");
    if (status === "open") throw new Conflict("period_not_generated");
    const blockers = await closeBlockers(tx, ctx, month);
    if (closeBlocked(blockers)) throw new Conflict("period_not_closable");
    await closePeriodRow(tx, start, by, now);
    await recordAudit(tx, ctx, {
      action: "billing.period.close",
      entityType: "billing_period",
      entityId: start,
      before: { status },
      after: { status: "closed" },
    });
    await emit(tx, ctx, {
      type: PERIOD_CLOSED,
      aggregateType: "billing_period",
      aggregateId: start,
      payload: { month, userId: by },
    });
    return { month };
  });
}

/**
 * Reopens a closed month with a reason, so corrections and late servicing
 * changes can be made. Later closed months stay closed: changes that run
 * forward (fees, coverage) are still refused until those reopen too.
 */
export async function reopenPeriod(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof reopenPeriodSchema>,
): Promise<{ month: string }> {
  authorize(ctx, REOPEN);
  const { month, reason } = reopenPeriodSchema.parse(input);
  const by = actingUser(ctx, REOPEN);
  const start = `${month}-01`;
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const status = await selectPeriodStatus(tx, start);
    if (status === undefined) throw new NotFound();
    if (status !== "closed") throw new Conflict("not_closed");
    const previous = await selectPeriod(tx, start);
    await reopenPeriodRow(tx, start);
    await recordAudit(tx, ctx, {
      action: "billing.period.reopen",
      entityType: "billing_period",
      entityId: start,
      before: {
        status,
        closedAt: previous?.closedAt?.toISOString() ?? null,
        closedBy: previous?.closedBy ?? null,
      },
      after: { status: "review" },
      reason,
    });
    await emit(tx, ctx, {
      type: PERIOD_REOPENED,
      aggregateType: "billing_period",
      aggregateId: start,
      payload: { month, userId: by },
    });
    return { month };
  });
}

/**
 * The register's ContractActs port (ADR-113). No ActorContext, like
 * `isLockedFrom`: the register's service has authorized its caller, and it
 * learns only which months have a statement or work entered by hand.
 */
export async function contractActsFrom(
  tx: Tx,
  contractId: string,
  day: string,
): Promise<{ approved: string[]; byHand: string[] }> {
  return selectContractActs(tx, contractId, `${day.slice(0, 7)}-01`);
}

/**
 * Servicing's `lateBillingMonth` port (ADR-113). A late part of an elevator
 * that a quarterly contract covered on the install day belongs on that
 * quarter's statement, before the quarter ends and after it, while its last
 * month is open and the statement not approved. No ActorContext, like `isLockedFrom`.
 */
export async function lateBillingMonth(
  tx: Tx,
  part: { elevatorId: string; installedOn: string },
): Promise<string | null> {
  const closing = `${quarterMonths(part.installedOn.slice(0, 7))[2]}-01`;
  if (await isLockedFrom(tx, closing)) return null;
  const found = await quarterlyContractOn(tx, {
    elevatorId: part.elevatorId,
    day: part.installedOn,
  });
  if (!found) return null;
  // Another address of the contract may be approved already: only its own act counts.
  const { approved } = await selectContractActs(tx, found.contractId, closing, found.buildingId);
  return approved.includes(closing.slice(0, 7)) ? null : closing;
}

/**
 * Quarterly contracts with a stop or part of this month to decide. Their
 * statement comes later, and once the month is closed a stop can't be decided.
 */
async function undecidedQuarterly(
  db: DbExecutor,
  ctx: ActorContext,
  month: string,
  later: readonly CoveredContract[],
): Promise<CloseBlockers["undecided"]> {
  if (later.length === 0) return [];
  const elevatorIds = later.flatMap((c) => c.elevatorIds);
  const open = new Set(
    await getElevatorsWithOpenItems(db, ctx, { elevatorIds, fromMonth: month, toMonth: month }),
  );
  return later
    .filter((c) => c.elevatorIds.some((id) => open.has(id)))
    .map((c) => ({ contractId: c.id, number: c.number }));
}

/** Counts and due contracts of one month; reading contracts needs `billing.read`. */
async function closeBlockers(
  db: DbExecutor,
  ctx: ActorContext,
  month: string,
): Promise<CloseBlockers> {
  const start = `${month}-01`;
  const counts = await selectCloseBlockers(db, start);
  const billed = await selectBilledActs(db, start);
  const { due, later } = await listDueContracts(db, ctx, month);
  return {
    ...counts,
    notBilled: due
      .filter((c) => !billed.has(actKey(c.id, null)))
      .flatMap((c) =>
        c.buildings
          .filter((b) => !billed.has(actKey(c.id, b.id)))
          .map((b) => ({
            contractId: c.id,
            number: c.number,
            address: c.buildings.length > 1 ? b.address : null,
          })),
      ),
    undecided: await undecidedQuarterly(db, ctx, month, later),
  };
}

/** What still blocks closing the month, for the month page (billing.read). */
export async function getCloseBlockers(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof closePeriodSchema>,
): Promise<CloseBlockers> {
  authorize(ctx, "billing.read");
  const { month } = closePeriodSchema.parse(input);
  return closeBlockers(db, ctx, month);
}
