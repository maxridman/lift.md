import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyPermissionHolders } from "@/modules/notifications";
import { type BillableContract, getBillableUnits } from "@/modules/register";
import { getBillingInputs } from "@/modules/servicing";
import {
  actingUser as platformActingUser,
  type ActorContext,
  authorize,
  type PermissionCode,
} from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { logger } from "@/platform/logger";
import { emit } from "@/platform/outbox";
import { Forbidden, PeriodLocked } from "@/platform/problem";

import { selectVatRules } from "../db/billing";
import { selectFeeOverrides } from "../db/fee-override";
import { selectManualCharges } from "../db/manual";
import {
  type AffectedKey,
  cancelDraftVersions,
  deleteDraftLines,
  insertLines,
  insertStatements,
  insertVersions,
  lockPeriodsExclusive,
  markPeriodGenerated,
  selectAffectedStatements,
  selectMonthStatements,
  selectPeriodStatus,
  setStatementFlags,
  updateDraftVersion,
} from "../db/statements";
import {
  computeStatement,
  ENGINE_VERSION,
  type IdlePolicy,
  type StatementInput,
  type StatementResult,
  type VatRuleInput,
} from "../engine";
import { canonicalJson } from "../engine/canonical";
import { generatePeriodSchema } from "../schemas";

/**
 * Month generation (docs/ARCHITECTURE.md section 5.6, step 2; ADR-049).
 * One transaction under the exclusive period lock, so no servicing or
 * register change lands mid-run: load inputs, compute each contract, then
 * create, replace or leave each statement's draft. An unchanged inputs hash
 * writes nothing. Approved statements are never recomputed: a changed hash
 * only sets `inputs_stale` for accounting to decide on a correction.
 */
const GENERATE = "billing.statement.generate" as const;
export const PERIOD_GENERATION_REQUESTED = "billing.period.generation_requested.v1";
export const GENERATE_SUBSCRIBER = "billing.period.generate";
export const REFRESH_SUBSCRIBER = "billing.inputs.refresh";

export interface GenerationResult {
  month: string;
  created: number;
  regenerated: number;
  unchanged: number;
  cancelled: number;
  stale: number;
  /** Contracts the engine refused (bad data, logged); their drafts are flagged. */
  failed: { contractId: string; reason: string }[];
}

const nextDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const monthStart = (month: string) => `${month}-01`;

function idlePolicyOf(contract: BillableContract): IdlePolicy {
  const params = contract.idleFeeParams;
  switch (contract.idleFeePolicy) {
    case "fixed_per_idle_day":
      return { kind: "fixed_per_idle_day", perDayBani: BigInt(String(params.perDayBani)) };
    case "waive_if_idle_at_least":
      return { kind: "waive_if_idle_at_least", thresholdDays: Number(params.thresholdDays) };
    case "no_adjustment":
      return { kind: "no_adjustment" };
    default:
      return { kind: "pro_rata_calendar_days" };
  }
}

export interface Computed {
  contract: BillableContract;
  input: StatementInput;
  result: StatementResult;
}

/**
 * Loads and computes the month for all contracts or the listed ones. The
 * caller holds the period lock. A part goes to the contract covering its
 * install day (else the first contract covering the elevator), so an
 * elevator moved between contracts is never billed twice for one part.
 */
export async function computeMonth(
  tx: Tx,
  ctx: ActorContext,
  month: string,
  contractIds?: string[],
): Promise<{ computed: Computed[]; failed: GenerationResult["failed"] }> {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  const contracts = await getBillableUnits(tx, ctx, { month, contractIds });
  const elevatorIds = [...new Set(contracts.flatMap((c) => c.units.map((u) => u.elevatorId)))];
  const { idlePeriods, parts } = await getBillingInputs(tx, ctx, { month, elevatorIds });
  const allRules: VatRuleInput[] = (await selectVatRules(tx))
    .filter((r) => ["service_fee", "spare_part", "manual"].includes(r.lineKind))
    .map((r) => ({
      id: r.id,
      buildingType: r.buildingType as VatRuleInput["buildingType"],
      lineKind: r.lineKind as VatRuleInput["lineKind"],
      treatment: r.treatment as VatRuleInput["treatment"],
      rateBp: r.rateBp,
      effective: { from: r.from, to: r.until === null ? null : nextDay(r.until) },
    }));
  // Manual rules go only to statements with manual lines, so adding one
  // never changes the inputs hash of the others.
  const vatRules = allRules.filter((r) => r.lineKind !== "manual");
  const manual = await selectManualCharges(
    tx,
    `${month}-01`,
    contracts.map((c) => c.id),
  );

  const overrides = await selectFeeOverrides(
    tx,
    `${month}-01`,
    contracts.map((c) => c.id),
  );

  const covers = (c: BillableContract, elevatorId: string, day: string) =>
    c.units.some(
      (u) =>
        u.elevatorId === elevatorId &&
        u.coverage.from <= day &&
        (u.coverage.to === null || day < u.coverage.to),
    );
  // The owner is chosen among all contracts, also when only some are computed:
  // else recomputing one of two contracts would bill the other's part again.
  const candidates =
    contractIds && parts.length > 0 ? await getBillableUnits(tx, ctx, { month }) : contracts;
  const partOwner = new Map<string, string>();
  for (const part of parts) {
    const holders = candidates.filter((c) => c.units.some((u) => u.elevatorId === part.elevatorId));
    const owner = holders.find((c) => covers(c, part.elevatorId, part.installedOn)) ?? holders[0];
    if (owner) partOwner.set(part.id, owner.id);
  }

  const computed: Computed[] = [];
  const failed: GenerationResult["failed"] = [];
  for (const contract of contracts) {
    const own = new Set(contract.units.map((u) => u.elevatorId));
    const input: StatementInput = {
      engineVersion: ENGINE_VERSION,
      period: { year, month: mon },
      contract: {
        id: contract.id,
        number: contract.number,
        validity: contract.validity,
        idlePolicy: idlePolicyOf(contract),
      },
      units: contract.units.map((u) => ({
        contractUnitId: u.contractUnitId,
        elevatorId: u.elevatorId,
        elevatorCode: u.elevatorCode,
        building: u.building,
        coverage: u.coverage,
        // A unit without a fee bills 0 and shows ZERO_FEE (and on the checklist).
        monthlyFeeBani: u.monthlyFeeBani ?? 0n,
        descriptionRo: u.descriptionRo,
      })),
      idlePeriods: idlePeriods
        .filter((p) => own.has(p.elevatorId))
        .map((p) => ({ id: p.id, elevatorId: p.elevatorId, range: { from: p.from, to: p.until } })),
      spareParts: parts
        .filter((p) => partOwner.get(p.id) === contract.id)
        .map((p) => ({
          id: p.id,
          elevatorId: p.elevatorId,
          installedOn: p.installedOn,
          // Approved after its own month closed: bills in this one (servicing's bill_in_month).
          ...(p.billInMonth ? { billedIn: p.billInMonth } : {}),
          name: p.partCode ? `${p.partName} (${p.partCode})` : p.partName,
          quantity: p.quantity,
          unit: p.unit,
          unitPriceBani: p.unitPriceBani,
        })),
      vatRules,
    };
    const charges = manual.filter((m) => m.contractId === contract.id);
    if (charges.length > 0) {
      input.manualCharges = charges.map((m) => ({
        id: m.id,
        elevatorId: m.elevatorId,
        description: m.description,
        quantity: m.quantity,
        unit: m.unit,
        unitPriceBani: m.unitPriceBani,
      }));
      input.vatRules = allRules;
    }
    // A unit that left the month since keeps its row but no longer bills.
    const onContract = new Set(contract.units.map((u) => u.contractUnitId));
    const amounts = overrides.filter((o) => onContract.has(o.contractUnitId));
    if (amounts.length > 0) {
      input.feeOverrides = amounts.map((o) => ({
        id: o.id,
        contractUnitId: o.contractUnitId,
        amountBani: o.amountBani,
      }));
    }
    try {
      computed.push({ contract, input, result: computeStatement(input) });
    } catch (error) {
      // The engine throws only on data the register should not allow (for
      // example one elevator on two units): skip this contract, keep the run.
      const reason = error instanceof Error ? error.message : "engine_error";
      logger().warn(
        { contractId: contract.id, month, reason },
        "billing engine refused a contract",
      );
      failed.push({ contractId: contract.id, reason });
    }
  }
  return { computed, failed };
}

export function versionValues(c: Computed) {
  return {
    netBani: c.result.netBani,
    vatBani: c.result.vatBani,
    totalBani: c.result.totalBani,
    inputsHash: c.result.inputsHash,
    engineVersion: c.result.engineVersion,
    warnings: c.result.warnings,
    snapshot: JSON.parse(canonicalJson(c.input)) as Record<string, unknown>,
  };
}

export function lineValues(versionId: string, c: Computed) {
  return c.result.lines.map((l) => ({
    id: newId(),
    statementVersionId: versionId,
    lineNo: l.lineNo,
    kind: l.kind,
    elevatorId: l.elevatorId,
    buildingId: l.buildingId,
    sourceType: l.sourceType,
    sourceId: l.sourceId,
    description: l.description,
    quantity: l.quantity,
    unit: l.unit,
    unitPriceBani: l.unitPriceBani,
    netBani: l.netBani,
    vatRuleId: l.vatRuleId,
    vatTreatment: l.vatTreatment,
    vatRateBp: l.vatRateBp,
    vatBani: l.vatBani,
    totalBani: l.totalBani,
    calculation: l.calculation,
  }));
}

export function actingUser(ctx: ActorContext, permission: PermissionCode = GENERATE): string {
  return platformActingUser(ctx, permission);
}

/**
 * Generates or refreshes the drafts of one month. Idempotent: a second run
 * with the same inputs writes only its audit row. Refuses a closed month.
 */
export async function generatePeriod(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof generatePeriodSchema>,
  deps: { now?: () => Date } = {},
): Promise<GenerationResult> {
  authorize(ctx, GENERATE);
  const { month, contractIds } = generatePeriodSchema.parse(input);
  const by = actingUser(ctx);
  const now = (deps.now ?? (() => new Date()))();
  const start = monthStart(month);
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    if ((await selectPeriodStatus(tx, start)) === "closed") throw new PeriodLocked();
    await markPeriodGenerated(tx, start, now);
    // With a list, only those contracts are computed and compared, so others keep their drafts.
    const { computed, failed } = await computeMonth(tx, ctx, month, contractIds);
    const existing = new Map(
      (await selectMonthStatements(tx, start, contractIds)).map((s) => [s.contractId, s]),
    );
    const result: GenerationResult = {
      month,
      created: 0,
      regenerated: 0,
      unchanged: 0,
      cancelled: 0,
      stale: 0,
      failed,
    };
    const newStatements: Parameters<typeof insertStatements>[1] = [];
    const newVersions: Parameters<typeof insertVersions>[1] = [];
    const newLines: Parameters<typeof insertLines>[1] = [];
    const replaced: { versionId: string; c: Computed }[] = [];
    const clearFlags: string[] = [];
    const markStale: string[] = [];
    const seen = new Set<string>();

    const addDraft = (statementId: string, versionNo: number, c: Computed) => {
      const versionId = newId();
      newVersions.push({
        id: versionId,
        statementId,
        versionNo,
        status: "draft",
        ...versionValues(c),
        createdBy: by,
        updatedBy: by,
        createdAt: now,
        updatedAt: now,
      });
      newLines.push(...lineValues(versionId, c));
    };

    for (const c of computed) {
      seen.add(c.contract.id);
      const s = existing.get(c.contract.id);
      if (!s) {
        const statementId = newId();
        newStatements.push({
          id: statementId,
          contractId: c.contract.id,
          clientId: c.contract.clientId,
          periodMonth: start,
          createdBy: by,
          updatedBy: by,
          createdAt: now,
          updatedAt: now,
        });
        addDraft(statementId, 1, c);
        result.created++;
      } else if (s.draft) {
        if (s.draft.inputsHash === c.result.inputsHash) result.unchanged++;
        else {
          replaced.push({ versionId: s.draft.id, c });
          result.regenerated++;
        }
        if (s.needsRegeneration) clearFlags.push(s.id);
      } else if (s.live) {
        if (s.live.inputsHash !== c.result.inputsHash) {
          result.stale++;
          if (!s.inputsStale) markStale.push(s.id);
        } else result.unchanged++;
      } else {
        // Every earlier version was discarded or superseded: start a new draft.
        addDraft(s.id, s.maxVersionNo + 1, c);
        result.created++;
      }
    }
    // Statements whose contract no longer bills this month (or was refused).
    const failedIds = new Set(failed.map((f) => f.contractId));
    const orphans = [...existing.values()].filter(
      (s) => !seen.has(s.contractId) && !failedIds.has(s.contractId),
    );
    const cancelIds = orphans.flatMap((s) => (s.draft ? [s.draft.id] : []));
    // A refused contract keeps its old draft: flag it so the checklist blocks approval.
    const refusedDrafts = [...existing.values()].filter(
      (s) => failedIds.has(s.contractId) && s.draft && !s.needsRegeneration,
    );
    result.cancelled = cancelIds.length;
    // A cancelled draft has nothing left to generate again: its flag would block closing.
    clearFlags.push(...orphans.filter((s) => s.draft && s.needsRegeneration).map((s) => s.id));
    for (const s of orphans) {
      if (!s.live) continue;
      result.stale++;
      if (!s.inputsStale) markStale.push(s.id);
    }

    await insertStatements(tx, newStatements);
    await insertVersions(tx, newVersions);
    await deleteDraftLines(
      tx,
      replaced.map((r) => r.versionId),
    );
    for (const { versionId, c } of replaced) {
      await updateDraftVersion(tx, versionId, {
        ...versionValues(c),
        updatedAt: now,
        updatedBy: by,
      });
      newLines.push(...lineValues(versionId, c));
    }
    await insertLines(tx, newLines);
    await cancelDraftVersions(tx, cancelIds, now, by);
    await setStatementFlags(tx, clearFlags, { needsRegeneration: false });
    await setStatementFlags(
      tx,
      refusedDrafts.map((s) => s.id),
      { needsRegeneration: true },
    );
    await setStatementFlags(tx, markStale, { inputsStale: true });

    const summary = {
      ...result,
      failed: result.failed.length,
      ...(contractIds ? { contractIds: contractIds.length } : {}),
    };
    await recordAudit(tx, ctx, {
      action: "billing.period.generate",
      entityType: "billing_period",
      entityId: start,
      before: null,
      after: summary,
    });
    await emit(tx, ctx, {
      type: "billing.period.generated.v1",
      aggregateType: "billing_period",
      aggregateId: start,
      payload: summary,
    });
    return result;
  });
}

/**
 * Asks the worker to generate a month on the caller's behalf. The job runs
 * with the user's permissions as they are at run time.
 */
export async function requestPeriodGeneration(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof generatePeriodSchema>,
): Promise<{ eventId: string }> {
  authorize(ctx, GENERATE);
  const { month } = generatePeriodSchema.parse(input);
  const userId = actingUser(ctx);
  return db.transaction(async (tx) => {
    if ((await selectPeriodStatus(tx, monthStart(month))) === "closed") throw new PeriodLocked();
    await recordAudit(tx, ctx, {
      action: "billing.period.request_generation",
      entityType: "billing_period",
      entityId: monthStart(month),
      before: null,
      after: { month },
    });
    const eventId = await emit(tx, ctx, {
      type: PERIOD_GENERATION_REQUESTED,
      aggregateType: "billing_period",
      aggregateId: monthStart(month),
      payload: { month, userId },
    });
    return { eventId };
  });
}

/**
 * After a servicing or register change (worker subscriber): recomputes the
 * hash of each affected statement in open months and flags it. A draft
 * whose inputs changed gets `needs_regeneration` (the next generation
 * replaces it); a live version gets `inputs_stale`. Writes only flags, so
 * the worker runs it without a user.
 */
export async function refreshAfterChange(
  db: Db,
  ctx: ActorContext,
  key: AffectedKey,
): Promise<{ flagged: number }> {
  authorize(ctx, GENERATE);
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const affected = await selectAffectedStatements(tx, key);
    const byMonth = new Map<string, string[]>();
    for (const a of affected) byMonth.set(a.month, [...(byMonth.get(a.month) ?? []), a.contractId]);
    let flagged = 0;
    for (const [month, contractIds] of byMonth) {
      const { computed } = await computeMonth(tx, ctx, month, contractIds);
      const hashes = new Map(computed.map((c) => [c.contract.id, c.result.inputsHash]));
      const rows = await selectMonthStatements(tx, monthStart(month), contractIds);
      const regen: string[] = [];
      const stale: string[] = [];
      for (const s of rows) {
        // No longer billable (no hash) counts as changed.
        const hash = hashes.get(s.contractId);
        if (s.draft && s.draft.inputsHash !== hash && !s.needsRegeneration) regen.push(s.id);
        if (s.live && s.live.inputsHash !== hash && !s.inputsStale) stale.push(s.id);
      }
      await setStatementFlags(tx, regen, { needsRegeneration: true });
      await setStatementFlags(tx, stale, { inputsStale: true });
      flagged += new Set([...regen, ...stale]).size;
      if (regen.length > 0 || stale.length > 0) {
        await recordAudit(tx, ctx, {
          action: "billing.statement.flag_inputs_changed",
          entityType: "billing_period",
          entityId: monthStart(month),
          before: null,
          after: { needsRegeneration: regen, inputsStale: stale, cause: key },
        });
      }
      // Approved statements that no longer match their inputs need a person
      // to decide on a correction (ADR-025): tell whoever generates billing.
      if (stale.length > 0) {
        await notifyPermissionHolders(tx, ctx, {
          template: "billing.statements.stale",
          data: { month, count: stale.length },
        });
      }
    }
    return { flagged };
  });
}
