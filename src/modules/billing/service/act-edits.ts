import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyPermissionHolders } from "@/modules/notifications";
import { contractOfUnit } from "@/modules/register";
import { actingUser, type ActorContext, authorize, can, systemActor } from "@/platform/actor";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { logger } from "@/platform/logger";
import { Conflict, DomainError, NotFound, PeriodLocked } from "@/platform/problem";

import {
  checkActsSchema,
  listActEditsSchema,
  recallActEditsSchema,
  saveActEditsSchema,
  saveManyActEditsSchema,
  sendActEditsSchema,
} from "../act-edits";
import { type ActState, actState, type StoredEdit, storedEditsSchema } from "../act-view";
import {
  type ActEditSetRow,
  type ActRow,
  buildingHasAct,
  clearActCheck,
  contractHasAct,
  insertActEditSet,
  selectActEditSet,
  selectActRows,
  selectCurrentActEditSets,
  selectOpenActEditSet,
  setActCheck,
  updateActEditSet,
} from "../db/act-edits";
import { selectCorrectionTarget } from "../db/period";
import { lockPeriodsExclusive, selectPeriodStatus } from "../db/statements";
import { type Act, describeEdits, previewEdits } from "./act-edits-apply";

/**
 * Accounting's side of editing acts (ADR-114): edits are saved as they are
 * typed, checked against the real data and priced, but nothing changes until
 * the Head of Servicing approves them (act-edits-decide.ts).
 */
const WRITE = "billing.act_edit.write" as const;
const APPROVE = "billing.act_edit.approve" as const;
/** Changes a billed contract at once, without anyone's approval; in no role default. */
export const DIRECT = "register.billed.direct" as const;

export type ActEditDeps = { now?: () => Date };
export const clock = (deps: ActEditDeps) => (deps.now ?? (() => new Date()))();

/** The act behind a statement of an open month. Takes the period key. */
export async function openAct(tx: Tx, statementId: string): Promise<Act & { hasDraft: boolean }> {
  await lockPeriodsExclusive(tx);
  const target = await selectCorrectionTarget(tx, statementId);
  if (!target) throw new NotFound();
  if (target.source === "milestone") throw new Conflict("milestone_statement");
  if ((await selectPeriodStatus(tx, target.periodMonth)) === "closed") throw new PeriodLocked();
  const [row] = await selectActRows(tx, { statementIds: [statementId] });
  if (!row) throw new NotFound();
  const { contractId, buildingId, clientId, month } = row;
  return { statementId, contractId, buildingId, clientId, month, hasDraft: target.hasDraft };
}

/** One set of edits as the screens show it; money as text. */
export interface ActEditSetView {
  id: string;
  status: "draft" | "sent" | "returned";
  version: number;
  edits: StoredEdit[];
  comment: string | null;
  beforeTotalBani: string;
  netBani: string;
  totalBani: string;
  sentAt: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export function setView(row: ActEditSetRow): ActEditSetView {
  return {
    id: row.id,
    status: row.status as ActEditSetView["status"],
    version: row.version,
    edits: storedEditsSchema.parse(row.edits),
    comment: row.comment,
    beforeTotalBani: String(row.beforeTotalBani),
    netBani: String(row.netBani),
    totalBani: String(row.totalBani),
    sentAt: row.sentAt?.toISOString() ?? null,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    decisionNote: row.decisionNote,
  };
}

/**
 * Saves the whole list of edits of one act over what was saved before. Each is
 * checked and the act's new total computed by applying them for real and
 * rolling back. An empty list takes the edits back.
 */
export async function saveActEdits(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof saveActEditsSchema>,
  deps: ActEditDeps = {},
): Promise<{ set: ActEditSetView | null }> {
  authorize(ctx, WRITE);
  const data = saveActEditsSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const now = clock(deps);
  return db.transaction(async (tx) => {
    const act = await openAct(tx, data.statementId);
    const open = await selectOpenActEditSet(tx, act.statementId);
    if (open?.status === "sent") throw new Conflict("act_edits_sent");
    if ((open?.id ?? null) !== data.setId || (open?.version ?? 0) !== data.version) {
      throw new Conflict("act_edits_changed");
    }
    if (!act.hasDraft && data.edits.length > 0) throw new Conflict("not_draft");

    const people = { requestId: ctx.requestId, proposer: by, approver: by };
    const { edits, state } = await describeEdits(tx, act, data.edits, people);
    if (edits.length === 0) {
      if (open) await withdraw(tx, ctx, open, by, now);
      return { set: null };
    }

    const setId = open?.id ?? newId();
    const [before] = await selectActRows(tx, { statementIds: [act.statementId] });
    const after = await previewEdits(tx, { act, edits, people, setId, now, state });
    const values = {
      edits,
      comment: data.comment ?? null,
      beforeNetBani: before!.draft!.netBani,
      beforeTotalBani: before!.draft!.totalBani,
      netBani: after.netBani,
      totalBani: after.totalBani,
      updatedAt: now,
    };
    if (open) {
      const saved = await updateActEditSet(tx, open, {
        ...values,
        editors: [...new Set([...open.editors, by])],
      });
      if (!saved) throw new Conflict("act_edits_changed");
    } else {
      await insertActEditSet(tx, {
        id: setId,
        statementId: act.statementId,
        ...values,
        createdBy: by,
        // Edits that came back keep the people who typed them.
        editors: [...new Set([...(await returnedEditors(tx, act.statementId)), by])],
        createdAt: now,
      });
    }
    await recordAudit(tx, ctx, {
      action: "billing.act_edit.save",
      entityType: "statement",
      entityId: act.statementId,
      before: open ? { edits: storedEditsSchema.parse(open.edits) } : null,
      after: { setId, edits, totalBani: String(after.totalBani) },
      ...(data.comment ? { reason: data.comment } : {}),
    });
    return { set: setView((await selectOpenActEditSet(tx, act.statementId))!) };
  });
}

export interface SavedActEdits {
  statementId: string;
  /** What is saved now, or why it was refused and which edit is at fault. */
  result:
    | { set: ActEditSetView | null }
    | {
        code: string;
        editId: string | null;
        /** What is saved now, when the list was made over something else. */
        current?: ActEditSetView | null;
      };
}

/** Saves several acts in one request; one that is refused doesn't hold back the rest. */
export async function saveManyActEdits(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof saveManyActEditsSchema>,
  deps: ActEditDeps = {},
): Promise<SavedActEdits[]> {
  authorize(ctx, WRITE);
  const { items } = saveManyActEditsSchema.parse(input);
  const saved: SavedActEdits[] = [];
  for (const item of items) {
    const { statementId } = item;
    try {
      const checked = saveActEditsSchema.safeParse(item);
      if (!checked.success) {
        saved.push({
          statementId,
          result: { code: "validation", editId: wrongEdit(item, checked) },
        });
        continue;
      }
      saved.push({ statementId, result: await saveActEdits(db, ctx, checked.data, deps) });
    } catch (error) {
      const editId = error instanceof DomainError ? (error.errors?.[0]?.path ?? null) : null;
      const code = refusalCode(error, statementId);
      if (code !== "act_edits_changed") {
        saved.push({ statementId, result: { code, editId } });
        continue;
      }
      const open = await db.transaction((tx) => selectOpenActEditSet(tx, statementId));
      saved.push({ statementId, result: { code, editId, current: open ? setView(open) : null } });
    }
  }
  return saved;
}

/** The id of the edit a failed check is about. */
function wrongEdit(item: Record<string, unknown>, { error }: z.ZodSafeParseError<unknown>) {
  const [list, index] = error.issues[0]?.path ?? [];
  const edit: unknown =
    list === "edits" && Array.isArray(item.edits) ? item.edits[Number(index)] : undefined;
  return editIdSchema.safeParse(edit).data?.id ?? null;
}
const editIdSchema = z.object({ id: z.uuid() });

/** A refusal's own code; anything unexpected is logged and told as "internal". */
export function refusalCode(error: unknown, entityId: string): string {
  if (error instanceof DomainError) return error.code;
  logger().error({ err: error, entityId }, "act edits: one of several failed");
  return "internal";
}

async function returnedEditors(tx: Tx, statementId: string): Promise<string[]> {
  const [last] = await selectCurrentActEditSets(tx, [statementId]);
  return last?.status === "returned" ? last.editors : [];
}

async function withdraw(tx: Tx, ctx: ActorContext, open: ActEditSetRow, by: string, now: Date) {
  const change = { status: "withdrawn" as const, decidedBy: by, decidedAt: now, updatedAt: now };
  if (!(await updateActEditSet(tx, open, change))) throw new Conflict("act_edits_changed");
  await recordAudit(tx, ctx, {
    action: "billing.act_edit.withdraw",
    entityType: "statement",
    entityId: open.statementId,
    before: { setId: open.id, edits: storedEditsSchema.parse(open.edits) },
    after: null,
  });
}

/** Sends the saved edits of the listed acts for approval, with one notice for all of them. */
export async function sendActEdits(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof sendActEditsSchema>,
  deps: ActEditDeps = {},
): Promise<{ sent: number }> {
  authorize(ctx, WRITE);
  const { month, sets } = sendActEditsSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const now = clock(deps);
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    if ((await selectPeriodStatus(tx, `${month}-01`)) === "closed") throw new PeriodLocked();
    for (const { setId, version } of sets) {
      const open = await selectActEditSet(tx, setId);
      if (!open) throw new NotFound();
      if (open.status !== "draft" || open.version !== version) {
        throw new Conflict("act_edits_changed");
      }
      const [act] = await selectActRows(tx, { statementIds: [open.statementId] });
      if (act?.month !== month) throw new NotFound();
      await updateActEditSet(tx, open, {
        status: "sent",
        sentBy: by,
        sentAt: now,
        updatedAt: now,
      });
      await recordAudit(tx, ctx, {
        action: "billing.act_edit.send",
        entityType: "statement",
        entityId: act.statementId,
        before: { status: "draft" },
        after: { status: "sent", setId: open.id, totalBani: String(open.totalBani) },
      });
    }
    // Telling the approvers needs their right, which accounting lacks.
    const notifier = systemActor("worker:billing.act-edits", [APPROVE], {
      requestId: ctx.requestId,
      onBehalfOf: by,
    });
    await notifyPermissionHolders(tx, notifier, {
      template: "billing.act_edits.sent",
      data: { month, count: sets.length },
    });
    return { sent: sets.length };
  });
}

/** Takes sent edits back to go on editing them, before anyone decides. */
export async function recallActEdits(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof recallActEditsSchema>,
  deps: ActEditDeps = {},
): Promise<{ set: ActEditSetView }> {
  authorize(ctx, WRITE);
  const { statementId } = recallActEditsSchema.parse(input);
  const now = clock(deps);
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const open = await selectOpenActEditSet(tx, statementId);
    if (open?.status !== "sent") throw new Conflict("act_edits_changed");
    const row = await updateActEditSet(tx, open, {
      status: "draft",
      sentBy: null,
      sentAt: null,
      updatedAt: now,
    });
    await recordAudit(tx, ctx, {
      action: "billing.act_edit.recall",
      entityType: "statement",
      entityId: statementId,
      before: { status: "sent", setId: open.id },
      after: { status: "draft" },
    });
    return { set: setView(row!) };
  });
}

/** Accounting's own "checked" ticks. One falls off by itself when the draft's inputs change. */
export async function checkActs(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof checkActsSchema>,
  deps: ActEditDeps = {},
): Promise<{ checked: boolean }> {
  authorize(ctx, WRITE);
  const { checked, ...data } = checkActsSchema.parse(input);
  const statementIds = [...new Set(data.statementIds)];
  const by = actingUser(ctx, WRITE);
  const checkedAt = clock(deps);
  return db.transaction(async (tx) => {
    const acts = await selectActRows(tx, { statementIds });
    if (acts.length !== statementIds.length) throw new NotFound();
    for (const { statementId, draft, checkedHash } of acts) {
      if (!draft) throw new Conflict("not_draft");
      const { inputsHash } = draft;
      if (checked) {
        await setActCheck(tx, { statementId, inputsHash, checkedBy: by, checkedAt });
      } else {
        await clearActCheck(tx, statementId);
      }
      await recordAudit(tx, ctx, {
        action: "billing.act_edit.check",
        entityType: "statement",
        entityId: statementId,
        before: { checked: checkedHash === inputsHash },
        after: { checked },
      });
    }
    return { checked };
  });
}

/** One act of the month's grid. */
export interface ActView {
  statementId: string;
  contractId: string;
  clientId: string;
  /** The address it bills, when the contract has several acts this month (ADR-115). */
  address: string | null;
  /** Null when its draft was deleted while edits were still open. */
  act: (ActState & { netBani: string; totalBani: string }) | null;
  /** Each elevator's amount on the draft, by contract unit. */
  lines: { contractUnitId: string; netBani: string; idleDays: number }[];
  /** The draft corrects an approved act, which stays when the draft is deleted. */
  correction: boolean;
  needsRegeneration: boolean;
  checked: boolean;
  set: ActEditSetView | null;
}

export function actView(row: ActRow, set: ActEditSetRow | undefined): ActView {
  const { draft } = row;
  const checked = draft !== null && row.checkedHash === draft.inputsHash;
  // Checked after its edits came back: accounting leaves the act as it is.
  const settled = checked && set?.status === "returned" && row.checkedAt! > set.decidedAt!;
  const act =
    draft && actState(draft.snapshot, new Map(draft.lines.map((l) => [l.sourceId, l.netBani])));
  return {
    statementId: row.statementId,
    contractId: row.contractId,
    clientId: row.clientId,
    address: row.buildingId && row.oneOfSeveral ? (act?.units[0]?.address ?? null) : null,
    act: act && { ...act, netBani: String(draft.netBani), totalBani: String(draft.totalBani) },
    lines: (draft?.lines ?? []).map((l) => ({
      contractUnitId: l.sourceId,
      netBani: l.netBani,
      idleDays: l.idleDays,
    })),
    correction: row.approved !== null,
    needsRegeneration: row.needsRegeneration,
    checked,
    set: set && !settled ? setView(set) : null,
  };
}

/** The month's draft acts with their edits, for the grid. */
export async function listActs(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listActEditsSchema>,
): Promise<ActView[]> {
  authorize(ctx, WRITE);
  const { month } = listActEditsSchema.parse(input);
  const rows = await selectActRows(db, { monthStart: `${month}-01` });
  const sets = await selectCurrentActEditSets(
    db,
    rows.map((r) => r.statementId),
  );
  const byStatement = new Map(sets.map((s) => [s.statementId, s]));
  return rows.map((r) => actView(r, byStatement.get(r.statementId)));
}

type DirectTarget = { contractId: string } | { buildingId: string } | { contractUnitId: string };

/**
 * Whether the person may change this contract or building by hand. Once it has
 * an act, a change goes through its edits and the Head of Servicing's approval
 * (Max, 2026-12-29); the holders of `register.billed.direct` are exempt. The
 * register's import calls the services directly and stays as it was.
 */
export async function needsActEdit(
  db: DbExecutor,
  ctx: ActorContext,
  target: DirectTarget,
): Promise<boolean> {
  authorize(ctx, "register.read");
  if (can(ctx, DIRECT)) return false;
  if ("buildingId" in target) return buildingHasAct(db, target.buildingId);
  return contractHasAct(
    db,
    "contractId" in target
      ? target.contractId
      : await contractOfUnit(db, ctx, target.contractUnitId),
  );
}

export async function assertDirectEdit(
  db: DbExecutor,
  ctx: ActorContext,
  target: DirectTarget,
): Promise<void> {
  if (await needsActEdit(db, ctx, target)) throw new Conflict("needs_act_edit");
}
