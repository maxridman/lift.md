import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyPermissionHolders } from "@/modules/notifications";
import {
  actingUser as platformActingUser,
  type ActorContext,
  authorize,
  type PermissionCode,
} from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { NotFound, PeriodLocked } from "@/platform/problem";

import { actKey } from "../act-key";
import {
  type AffectedKey,
  cancelDraftVersions,
  deleteDraftLines,
  insertLines,
  insertStatements,
  insertVersions,
  lockPeriodsExclusive,
  markPeriodGenerated,
  type MonthStatementRow,
  selectAffectedStatements,
  selectMonthStatements,
  selectPeriodStatus,
  setStatementFlags,
  updateDraftVersion,
} from "../db/statements";
import { canonicalJson } from "../engine/canonical";
import { generatePeriodSchema } from "../schemas";
import { type Computed, computeMonth, type FailedContract } from "./compute-month";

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
  /** Acts the engine refused (bad data, logged); their drafts are flagged. */
  failed: FailedContract[];
}

const monthStart = (month: string) => `${month}-01`;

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

/**
 * Which acts a run for one change touches. Without it every act of the month's
 * (or the listed) contracts is made or refreshed. An act that was deleted, or
 * never made for its address, is made only when `acts` names it.
 */
export interface GenerationScope {
  /** `actKey`s to make or refresh. */
  acts: ReadonlySet<string>;
  /** Refresh the contracts' other acts too, as far as they exist. */
  siblings: boolean;
  /** Contracts whose act is split by address in this run: all their acts are made. */
  splitContracts?: ReadonlySet<string>;
}

function wantedActs(rows: readonly MonthStatementRow[], scope: GenerationScope | undefined) {
  if (!scope) return () => true;
  const present = new Set(
    rows.filter((s) => s.draft || s.issued).map((s) => actKey(s.contractId, s.buildingId)),
  );
  return (key: string, contractId: string) =>
    scope.acts.has(key) ||
    (scope.siblings && present.has(key)) ||
    (scope.splitContracts?.has(contractId) ?? false);
}

/** An unissued draft for a whole contract: generating the month splits it (ADR-115). */
const mustSplit = (s: MonthStatementRow) => s.buildingId === null && !s.issued;

/** The acts a person ticked; one that still covers a whole contract is split. */
async function listedActs(tx: Tx, monthStart: string, statementIds: readonly string[]) {
  const ids = new Set(statementIds);
  const rows = (await selectMonthStatements(tx, monthStart)).filter((s) => ids.has(s.id));
  if (rows.length !== ids.size) throw new NotFound();
  const scope: GenerationScope = {
    acts: new Set(rows.map((s) => actKey(s.contractId, s.buildingId))),
    siblings: false,
    splitContracts: new Set(rows.filter(mustSplit).map((s) => s.contractId)),
  };
  return { scope, contractIds: [...new Set(rows.map((s) => s.contractId))] };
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
  deps: { now?: () => Date; scope?: GenerationScope } = {},
): Promise<GenerationResult> {
  authorize(ctx, GENERATE);
  const { month, statementIds, ...rest } = generatePeriodSchema.parse(input);
  const by = actingUser(ctx);
  const now = (deps.now ?? (() => new Date()))();
  const start = monthStart(month);
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    if ((await selectPeriodStatus(tx, start)) === "closed") throw new PeriodLocked();
    await markPeriodGenerated(tx, start, now);
    // With a list, only those acts are computed and compared, so others keep their drafts.
    const listed = statementIds && (await listedActs(tx, start, statementIds));
    const scope = deps.scope ?? listed?.scope;
    const contractIds = rest.contractIds ?? listed?.contractIds;
    const all = await computeMonth(tx, ctx, month, contractIds, { split: !deps.scope });
    const rows = await selectMonthStatements(tx, start, contractIds);
    const wanted = wantedActs(rows, scope);
    const computed = all.computed.filter((c) => wanted(c.key, c.contract.id));
    const failed = all.failed.filter((f) => wanted(f.key, f.contractId));
    const existing = new Map(
      rows
        .map((s) => [actKey(s.contractId, s.buildingId), s] as const)
        .filter(([key, s]) => wanted(key, s.contractId)),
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
      seen.add(c.key);
      const s = existing.get(c.key);
      if (!s) {
        const statementId = newId();
        newStatements.push({
          id: statementId,
          contractId: c.contract.id,
          clientId: c.contract.clientId,
          buildingId: c.buildingId,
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
        if (s.needsRegeneration && !mustSplit(s)) clearFlags.push(s.id);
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
    // Statements whose contract or address no longer bills this month (or was refused).
    const failedKeys = new Set(failed.map((f) => f.key));
    const orphans = [...existing]
      .filter(([key]) => !seen.has(key) && !failedKeys.has(key))
      .map(([, s]) => s);
    const cancelIds = orphans.flatMap((s) => (s.draft ? [s.draft.id] : []));
    // A refused contract keeps its old draft: flag it so the checklist blocks approval.
    const refusedDrafts = [...existing]
      .filter(([key, s]) => failedKeys.has(key) && s.draft && !s.needsRegeneration)
      .map(([, s]) => s);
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
      ...(statementIds ? { statementIds: statementIds.length } : {}),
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
      const hashes = new Map(computed.map((c) => [c.key, c.result.inputsHash]));
      const rows = await selectMonthStatements(tx, monthStart(month), contractIds);
      const regen: string[] = [];
      const stale: string[] = [];
      // An address that never had its act: the contract's drafts say "generate again".
      const known = new Set(rows.map((s) => actKey(s.contractId, s.buildingId)));
      const newAddress = new Set(
        computed.filter((c) => !known.has(c.key)).map((c) => c.contract.id),
      );
      for (const s of rows) {
        // No longer billable (no hash) counts as changed.
        const hash = hashes.get(actKey(s.contractId, s.buildingId));
        const changed = s.draft?.inputsHash !== hash || newAddress.has(s.contractId);
        if (s.draft && changed && !s.needsRegeneration) regen.push(s.id);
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
