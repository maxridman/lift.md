import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, type FieldError, NotFound, ValidationFailed } from "@/platform/problem";

import {
  cancelContractUnit,
  insertContract,
  insertContractUnit,
  insertFee,
  insertQuarterlyPeriod,
  selectContract,
  selectContractUnit,
  selectContractUnits,
  selectElevator,
  selectFees,
  selectQuarterlyPeriods,
  setCoverage,
  updateContractRow,
  updateFeeRow,
  updateQuarterlyPeriod,
} from "../db/register";
import {
  addDays,
  firstOfMonth,
  formatRange,
  parseRange,
  type Range,
  rangeText,
} from "../engine/periods";
import {
  attachElevatorSchema,
  cancelUnitSchema,
  createContractSchema,
  endCoverageSchema,
  setContractNumberSchema,
  setMonthlyFeeSchema,
  setStatementCycleSchema,
  terminateContractSchema,
  updateContractSchema,
} from "../schemas";
import { liveClient } from "./clients";
import {
  actingUserId,
  assertOpenFrom,
  type Deps,
  lockPeriodsFirst,
  mapConflicts,
  nowOf,
} from "./common";

/**
 * Contracts, the elevators they cover and the monthly fees
 * (docs/DATABASE.md section 3). Rules:
 * - an elevator is covered by one contract at a time (database exclusion
 *   constraint; adjacent and open-ended periods are fine);
 * - coverage lies inside the contract's validity, fees inside coverage;
 * - a fee applies from the 1st of a month, net of VAT (OQ-03), until the
 *   next fee or the end of coverage; at most one fee per unit per day;
 * - terminating a contract ends its validity and its units' coverage on the
 *   last day, and cuts fee periods at the end of that month; units that would
 *   only start later are cancelled (kept, marked cancelled_at, never in force);
 * - fee periods are whole months, so the last one may run past a mid-month
 *   coverage end; billing pro-rates by coverage;
 * - locks are always taken contract first, then unit, then elevator.
 * Contracts and units need `register.contract.write`, fees `register.fee.write`.
 */
const CONTRACT = "register.contract.write" satisfies PermissionCode;
const FEE = "register.fee.write" satisfies PermissionCode;

/** The 1st of the month after `day` (the exclusive end of a fee period covering `day`). */
function monthAfter(day: string): string {
  return firstOfMonth(addDays(firstOfMonth(day), 32));
}

/**
 * Tells billing that a contract's number, stop policy or elevators changed
 * from a day on, so its worker flags the statements that no longer match.
 */
async function contractChanged(tx: Tx, ctx: ActorContext, contractId: string, fromDay: string) {
  await emit(tx, ctx, {
    type: "register.contract.changed.v1",
    aggregateType: "contract",
    aggregateId: contractId,
    payload: { contractId, fromMonth: fromDay.slice(0, 7) },
  });
}

type IdleInput = z.output<typeof createContractSchema>;
function idleParams(data: IdleInput | z.output<typeof updateContractSchema>) {
  if (data.idleFeePolicy === "fixed_per_idle_day") {
    return { perDayBani: data.idleFeeParams.perDayBani.toString() };
  }
  if (data.idleFeePolicy === "waive_if_idle_at_least") {
    return { thresholdDays: data.idleFeeParams.thresholdDays };
  }
  return {};
}

export async function createContract(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createContractSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, CONTRACT);
  const data = createContractSchema.parse(input);
  const by = actingUserId(ctx, CONTRACT);
  const id = newId();
  const now = nowOf(deps);
  const validity = formatRange(data.validFrom, data.validUntil);
  const params = idleParams(data);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      await liveClient(tx, data.clientId);
      await insertContract(tx, {
        id,
        clientId: data.clientId,
        kind: data.kind,
        number: data.number,
        signedOn: data.signedOn,
        validity,
        paymentTermsDays: data.paymentTermsDays,
        idleFeePolicy: data.idleFeePolicy,
        idleFeeParams: params,
        createdAt: now,
        updatedAt: now,
        createdBy: by,
        updatedBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "register.contract.create",
        entityType: "contract",
        entityId: id,
        after: {
          clientId: data.clientId,
          kind: data.kind,
          number: data.number,
          signedOn: data.signedOn,
          validity,
          paymentTermsDays: data.paymentTermsDays,
          idleFeePolicy: data.idleFeePolicy,
          idleFeeParams: params,
        },
      });
    }),
  );
  return { id };
}

async function openContract(tx: DbExecutor, id: string) {
  const row = await selectContract(tx, id, true);
  if (!row) throw new NotFound();
  if (row.status === "terminated") throw new Conflict("contract_terminated");
  return row;
}

export async function updateContract(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateContractSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONTRACT);
  const data = updateContractSchema.parse(input);
  const by = actingUserId(ctx, CONTRACT);
  const params = idleParams(data);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      const before = await openContract(tx, data.contractId);
      await updateContractRow(tx, data.contractId, {
        number: data.number,
        signedOn: data.signedOn,
        paymentTermsDays: data.paymentTermsDays,
        idleFeePolicy: data.idleFeePolicy,
        idleFeeParams: params,
        updatedAt: nowOf(deps),
        updatedBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "register.contract.update",
        entityType: "contract",
        entityId: data.contractId,
        before: {
          number: before.number,
          signedOn: before.signedOn,
          paymentTermsDays: before.paymentTermsDays,
          idleFeePolicy: before.idleFeePolicy,
          idleFeeParams: before.idleFeeParams as Record<string, string | number>,
        },
        after: {
          number: data.number,
          signedOn: data.signedOn,
          paymentTermsDays: data.paymentTermsDays,
          idleFeePolicy: data.idleFeePolicy,
          idleFeeParams: params,
        },
      });
      const billed = (row: { number: string; idleFeePolicy: string; idleFeeParams: unknown }) =>
        canonicalFields([row.number, row.idleFeePolicy, row.idleFeeParams]);
      if (
        billed(before) !==
        billed({ number: data.number, idleFeePolicy: data.idleFeePolicy, idleFeeParams: params })
      ) {
        await contractChanged(tx, ctx, data.contractId, parseRange(before.validity).from);
      }
    }),
  );
}

/** Compares a few stored fields as text; the parameters hold one key at most. */
const canonicalFields = (fields: readonly unknown[]) => JSON.stringify(fields);

/** Changes only the contract's number (an approved edit of its statement, ADR-114). */
export async function setContractNumber(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setContractNumberSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONTRACT);
  const { contractId, number } = setContractNumberSchema.parse(input);
  const by = actingUserId(ctx, CONTRACT);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      const before = await openContract(tx, contractId);
      if (before.number === number) return;
      await updateContractRow(tx, contractId, { number, updatedAt: nowOf(deps), updatedBy: by });
      await recordAudit(tx, ctx, {
        action: "register.contract.set_number",
        entityType: "contract",
        entityId: contractId,
        before: { number: before.number },
        after: { number },
      });
      await contractChanged(tx, ctx, contractId, parseRange(before.validity).from);
    }),
  );
}

export async function attachElevatorToContract(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof attachElevatorSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, CONTRACT);
  const data = attachElevatorSchema.parse(input);
  const id = newId();
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      await lockPeriodsFirst(tx, deps, data.coverageFrom);
      const contract = await openContract(tx, data.contractId);
      // Installation and supply contracts are paid by milestones, never monthly (ADR-059).
      if (contract.kind !== "servicing") throw new Conflict("contract_not_servicing");
      const elevator = await selectElevator(tx, data.elevatorId, true);
      if (!elevator || elevator.archivedAt) throw new NotFound();
      if (elevator.status !== "active") throw new Conflict("elevator_decommissioned");
      const validity = parseRange(contract.validity);
      if (data.coverageFrom < validity.from) {
        throw new ValidationFailed([{ path: "coverageFrom", code: "outside_contract" }]);
      }
      if (
        validity.to !== null &&
        (data.coverageUntil === null || data.coverageUntil >= validity.to)
      ) {
        throw new ValidationFailed([{ path: "coverageUntil", code: "outside_contract" }]);
      }
      if (validity.to !== null && data.coverageFrom >= validity.to) {
        throw new ValidationFailed([{ path: "coverageFrom", code: "outside_contract" }]);
      }
      await assertOpenFrom(tx, deps, data.coverageFrom);
      const coverage = formatRange(data.coverageFrom, data.coverageUntil);
      await insertContractUnit(tx, {
        id,
        contractId: data.contractId,
        elevatorId: data.elevatorId,
        coverage,
      });
      await recordAudit(tx, ctx, {
        action: "register.contract_unit.attach",
        entityType: "contract_unit",
        entityId: id,
        after: { contractId: data.contractId, elevatorId: data.elevatorId, coverage },
      });
      await contractChanged(tx, ctx, data.contractId, data.coverageFrom);
    }),
  );
  return { id };
}

/**
 * Ends a unit's coverage on `lastDay` (inclusive) and cuts its fee periods at
 * the end of that month. Refused if a fee period starts after that month.
 */
async function endUnit(
  tx: Tx,
  ctx: ActorContext,
  unitId: string,
  lastDay: string,
  options: { refuseLater: boolean },
  deps: Deps,
) {
  const unit = await selectContractUnit(tx, unitId, true);
  if (!unit || unit.cancelledAt) throw new NotFound();
  const coverage = parseRange(unit.coverage);
  if (lastDay < coverage.from) {
    throw new ValidationFailed([{ path: "lastDay", code: "before_start" }]);
  }
  const end = addDays(lastDay, 1);
  if (coverage.to !== null && end > coverage.to && options.refuseLater) {
    throw new ValidationFailed([{ path: "lastDay", code: "after_end" }]);
  }
  if (coverage.to !== null && end >= coverage.to) return false;
  await assertOpenFrom(tx, deps, end);
  const feeEnd = monthAfter(lastDay);
  const fees = await selectFees(tx, unitId);
  if (fees.some((f) => parseRange(f.effective).from >= feeEnd))
    throw new Conflict("fees_after_end");
  for (const fee of fees) {
    const range = parseRange(fee.effective);
    if (range.to === null || range.to > feeEnd) {
      await updateFeeRow(tx, fee.id, { effective: rangeText({ from: range.from, to: feeEnd }) });
    }
  }
  const next = rangeText({ from: coverage.from, to: end });
  await setCoverage(tx, unitId, next);
  await recordAudit(tx, ctx, {
    action: "register.contract_unit.end_coverage",
    entityType: "contract_unit",
    entityId: unitId,
    before: { coverage: unit.coverage },
    after: { coverage: next },
  });
  return true;
}

export async function endCoverage(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof endCoverageSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONTRACT);
  const { contractUnitId, lastDay } = endCoverageSchema.parse(input);
  await db.transaction(async (tx) => {
    const peek = await selectContractUnit(tx, contractUnitId);
    if (!peek) throw new NotFound();
    await lockPeriodsFirst(tx, deps, lastDay);
    await openContract(tx, peek.contractId);
    const ended = await endUnit(tx, ctx, contractUnitId, lastDay, { refuseLater: true }, deps);
    if (ended) await contractChanged(tx, ctx, peek.contractId, addDays(lastDay, 1));
  });
}

/** Cancels a unit entered by mistake: it stops counting anywhere (coverage, fees), kept for the record. */
export async function cancelContractUnitEntry(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof cancelUnitSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONTRACT);
  const { contractUnitId, reason } = cancelUnitSchema.parse(input);
  await db.transaction(async (tx) => {
    const peek = await selectContractUnit(tx, contractUnitId);
    if (!peek || peek.cancelledAt) throw new NotFound();
    await lockPeriodsFirst(tx, deps, parseRange(peek.coverage).from);
    await openContract(tx, peek.contractId);
    await cancelUnit(tx, ctx, contractUnitId, reason, deps);
    await contractChanged(tx, ctx, peek.contractId, parseRange(peek.coverage).from);
  });
}

async function cancelUnit(tx: Tx, ctx: ActorContext, unitId: string, reason: string, deps: Deps) {
  const unit = await selectContractUnit(tx, unitId, true);
  if (!unit || unit.cancelledAt) throw new NotFound();
  // The unit stops counting from its first day.
  await assertOpenFrom(tx, deps, parseRange(unit.coverage).from);
  await cancelContractUnit(tx, unitId, nowOf(deps));
  await recordAudit(tx, ctx, {
    action: "register.contract_unit.cancel",
    entityType: "contract_unit",
    entityId: unitId,
    before: { coverage: unit.coverage },
    after: { cancelled: true, reason },
  });
}

/** Ends the contract on `lastDay`: validity, coverage and fee periods. Audited, with an event. */
export async function terminateContract(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof terminateContractSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONTRACT);
  const { contractId, lastDay, reason } = terminateContractSchema.parse(input);
  const by = actingUserId(ctx, CONTRACT);
  await db.transaction(async (tx) => {
    await lockPeriodsFirst(tx, deps, lastDay);
    const contract = await selectContract(tx, contractId, true);
    if (!contract) throw new NotFound();
    if (contract.status === "terminated") throw new Conflict("already_terminated");
    const validity = parseRange(contract.validity);
    if (lastDay < validity.from)
      throw new ValidationFailed([{ path: "lastDay", code: "before_start" }]);
    const end = addDays(lastDay, 1);
    const nextValidity = rangeText({
      from: validity.from,
      to: validity.to !== null && validity.to < end ? validity.to : end,
    });
    for (const unit of await selectContractUnits(tx, contractId)) {
      const coverage = parseRange(unit.coverage);
      if (coverage.from > lastDay) {
        await cancelUnit(tx, ctx, unit.id, `contract terminated: ${reason}`, deps);
      } else {
        await endUnit(tx, ctx, unit.id, lastDay, { refuseLater: false }, deps);
      }
    }
    await updateContractRow(tx, contractId, {
      status: "terminated",
      validity: nextValidity,
      updatedAt: nowOf(deps),
      updatedBy: by,
    });
    await recordAudit(tx, ctx, {
      action: "register.contract.terminate",
      entityType: "contract",
      entityId: contractId,
      before: { status: contract.status, validity: contract.validity },
      after: { status: "terminated", validity: nextValidity, reason },
    });
    await emit(tx, ctx, {
      type: "register.contract.terminated.v1",
      aggregateType: "contract",
      aggregateId: contractId,
      payload: { contractId, clientId: contract.clientId, lastDay },
    });
  });
}

/**
 * Sets the monthly fee from `fromMonth` on: the period in force then is cut
 * at that month, and the new fee runs until the next later fee or the end of
 * coverage. A month that already starts a period gets its amount replaced.
 */
export async function setMonthlyFee(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setMonthlyFeeSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, FEE);
  const data = setMonthlyFeeSchema.parse(input);
  const by = actingUserId(ctx, FEE);
  const start = `${data.fromMonth}-01`;
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      // A closed month's fees were billed; changes start in an open month (ADR-025).
      await assertOpenFrom(tx, deps, start);
      const peek = await selectContractUnit(tx, data.contractUnitId);
      if (!peek) throw new NotFound();
      await openContract(tx, peek.contractId);
      const unit = await selectContractUnit(tx, data.contractUnitId, true);
      if (!unit || unit.cancelledAt) throw new NotFound();
      const coverage = parseRange(unit.coverage);
      if (start < firstOfMonth(coverage.from) || (coverage.to !== null && start >= coverage.to)) {
        throw new ValidationFailed([{ path: "fromMonth", code: "outside_coverage" }]);
      }
      const coverageFeeEnd = coverage.to === null ? null : monthAfter(addDays(coverage.to, -1));
      const fees = (await selectFees(tx, unit.id)).map((f) => ({
        ...f,
        range: parseRange(f.effective),
      }));
      const same = fees.find((f) => f.range.from === start);
      const current = fees.find(
        (f) => f.range.from < start && (f.range.to === null || f.range.to > start),
      );
      const before = same ?? current;
      if (same) {
        if (same.monthlyFeeBani === data.monthlyFeeBani) return;
        await updateFeeRow(tx, same.id, { monthlyFeeBani: data.monthlyFeeBani });
      } else {
        let end: string | null;
        if (current) {
          end = current.range.to;
          await updateFeeRow(tx, current.id, {
            effective: rangeText({ from: current.range.from, to: start }),
          });
        } else {
          const later = fees
            .filter((f) => f.range.from > start)
            .map((f) => f.range.from)
            .sort()[0];
          end = later ?? coverageFeeEnd;
        }
        await insertFee(tx, {
          id: newId(),
          contractUnitId: unit.id,
          effective: rangeText({ from: start, to: end }),
          monthlyFeeBani: data.monthlyFeeBani,
          createdAt: nowOf(deps),
          createdBy: by,
        });
      }
      await recordAudit(tx, ctx, {
        action: "register.fee.set",
        entityType: "contract_unit",
        entityId: unit.id,
        before: before
          ? { from: before.range.from, monthlyFeeBani: before.monthlyFeeBani.toString() }
          : null,
        after: { from: start, monthlyFeeBani: data.monthlyFeeBani.toString() },
        ...(data.reason ? { reason: data.reason } : {}),
      });
      await emit(tx, ctx, {
        type: "register.fee.changed.v1",
        aggregateType: "contract_unit",
        aggregateId: unit.id,
        payload: {
          contractUnitId: unit.id,
          contractId: unit.contractId,
          fromMonth: data.fromMonth,
          monthlyFeeBani: data.monthlyFeeBani.toString(),
        },
      });
    }),
  );
}

/**
 * Bills the contract by quarter or by month from the start of a calendar
 * quarter on, until changed again (ADR-113); a later change already entered is
 * replaced. Refused in a closed month, once a statement from that month on was
 * approved (its months would be billed twice or never), and while such a month
 * has lines or amounts entered by hand, which would land on another statement.
 */
export async function setStatementCycle(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setStatementCycleSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONTRACT);
  const { contractId, cycle, fromMonth } = setStatementCycleSchema.parse(input);
  if (!deps.contractActs) throw new Error("register needs deps.contractActs (composition)");
  const { contractActs } = deps;
  const by = actingUserId(ctx, CONTRACT);
  const start = `${fromMonth}-01`;
  const now = nowOf(deps);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      await assertOpenFrom(tx, deps, start);
      const contract = await openContract(tx, contractId);
      if (contract.kind !== "servicing") throw new Conflict("contract_not_servicing");
      const validity = parseRange(contract.validity);
      if (validity.to !== null && start >= validity.to) {
        throw new ValidationFailed([{ path: "fromMonth", code: "outside_contract" }]);
      }
      const periods = (await selectQuarterlyPeriods(tx, contractId)).map((p) => ({
        id: p.id,
        range: parseRange(p.effective),
      }));
      const later = periods.filter((p) => p.range.from >= start);
      // The period in force on `start`, or one that ends right there.
      const current = periods.find(
        (p) => p.range.from < start && (p.range.to === null || p.range.to >= start),
      );
      const next = nextPeriods(cycle, start, periods);
      const before = periods.map((p) => rangeText(p.range));
      if (before.join() === next.join()) return;

      const acts = await contractActs.from(tx, contractId, start);
      if (acts.approved.length > 0) {
        throw new Conflict(
          "quarter_already_billed",
          monthErrors(acts.approved, "quarter_already_billed"),
        );
      }
      if (acts.byHand.length > 0) {
        throw new Conflict(
          "quarter_has_manual_lines",
          monthErrors(acts.byHand, "quarter_has_manual_lines"),
        );
      }

      for (const p of later) {
        await updateQuarterlyPeriod(tx, p.id, { cancelledAt: now, cancelledBy: by });
      }
      if (current) {
        const to = cycle === "quarter" ? null : start;
        await updateQuarterlyPeriod(tx, current.id, {
          effective: rangeText({ from: current.range.from, to }),
        });
      } else if (cycle === "quarter") {
        await insertQuarterlyPeriod(tx, {
          id: newId(),
          contractId,
          effective: rangeText({ from: start, to: null }),
          createdAt: now,
          createdBy: by,
        });
      }
      await recordAudit(tx, ctx, {
        action: "register.contract.statement_cycle",
        entityType: "contract",
        entityId: contractId,
        before: { quarterly: before },
        after: { cycle, from: start, quarterly: next },
      });
      await emit(tx, ctx, {
        type: "register.contract.cycle_changed.v1",
        aggregateType: "contract",
        aggregateId: contractId,
        payload: { contractId, fromMonth },
      });
    }),
  );
}

/** The quarterly periods after billing by `cycle` from `start` on, as range texts. */
function nextPeriods(
  cycle: "month" | "quarter",
  start: string,
  periods: readonly { range: Range }[],
): string[] {
  const kept = periods.filter((p) => p.range.from < start).map((p) => p.range);
  const last = kept.at(-1);
  const reaches = last !== undefined && (last.to === null || last.to >= start);
  const closed = reaches ? kept.slice(0, -1) : kept;
  if (cycle === "month") {
    return [...closed, ...(reaches ? [{ from: last.from, to: start }] : [])].map(rangeText);
  }
  return [...closed, { from: reaches ? last.from : start, to: null }].map(rangeText);
}

/** The months in the way, so the screen can name them. */
const monthErrors = (months: readonly string[], code: string): FieldError[] =>
  months.map((path) => ({ path, code }));
