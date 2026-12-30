import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { notifyUsers } from "@/modules/notifications";
import { actingUser, type ActorContext, authorize, can, systemActor } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "@/platform/problem";

import { approveActEditsSchema, previewActEditsSchema, returnActEditsSchema } from "../act-edits";
import { type StoredEdit, storedEditsSchema } from "../act-view";
import {
  type ActEditSetRow,
  countReturnedActEditSets,
  countSentActEditSets,
  insertActEditSet,
  selectActEditSet,
  selectActRows,
  selectSentActEditSets,
  updateActEditSet,
} from "../db/act-edits";
import { lockPeriodsExclusive } from "../db/statements";
import {
  type ActEditDeps,
  type ActView,
  actView,
  clock,
  DIRECT,
  openAct,
  refusalCode,
} from "./act-edits";
import { applyEdits, previewEdits } from "./act-edits-apply";

/** The Head of Servicing's side of editing acts (ADR-114): see, apply or send back. */
const APPROVE = "billing.act_edit.approve" as const;
const WRITE = "billing.act_edit.write" as const;
const LIST_LIMIT = 500;

/**
 * The act edits that wait for this reader (the start page, ADR-117): sent
 * ones for who approves, returned ones for who writes them; null for the side
 * the reader is not on.
 */
export async function countActEdits(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<{ waiting: number | null; returned: { n: number; month: string | null } | null }> {
  const approves = can(ctx, APPROVE);
  const writes = can(ctx, WRITE);
  if (!approves && !writes) throw new Forbidden(APPROVE);
  const [waiting, returned] = await Promise.all([
    approves ? countSentActEditSets(db) : null,
    writes ? countReturnedActEditSets(db) : null,
  ]);
  return { waiting, returned };
}

/** A sent set with the act it changes and who sent it. */
export interface SentActEdits extends ActView {
  month: string;
  sentBy: string;
}

export async function listSentActEdits(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<{ items: SentActEdits[]; truncated: boolean }> {
  authorize(ctx, APPROVE);
  const sets = await selectSentActEditSets(db, LIST_LIMIT + 1);
  const shown = sets.slice(0, LIST_LIMIT);
  if (shown.length === 0) return { items: [], truncated: false };
  const rows = await selectActRows(db, { statementIds: shown.map((s) => s.statementId) });
  const byId = new Map(rows.map((r) => [r.statementId, r]));
  return {
    items: shown.map((s) => {
      const row = byId.get(s.statementId)!;
      return { ...actView(row, s), month: row.month, sentBy: s.sentBy! };
    }),
    truncated: sets.length > LIST_LIMIT,
  };
}

async function sentSet(tx: Tx, setId: string, version?: number): Promise<ActEditSetRow> {
  const set = await selectActEditSet(tx, setId);
  if (!set) throw new NotFound();
  if (set.status !== "sent" || (version !== undefined && set.version !== version)) {
    throw new Conflict("act_edits_changed");
  }
  return set;
}

/** The accepted edits and those that go back; the listed ids must all be in the set. */
function split(set: ActEditSetRow, accept: readonly string[] | undefined) {
  const all = storedEditsSchema.parse(set.edits);
  if (!accept) return { accepted: all, refused: [] as StoredEdit[] };
  const ids = new Set(accept);
  const accepted = all.filter((e) => ids.has(e.edit.id));
  if (accepted.length !== ids.size) throw new Conflict("act_edits_changed");
  return { accepted, refused: all.filter((e) => !ids.has(e.edit.id)) };
}

/** What the act comes to with all or some of the sent edits, from today's data. */
export async function previewSentActEdits(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof previewActEditsSchema>,
  deps: ActEditDeps = {},
): Promise<{ netBani: string; totalBani: string }> {
  authorize(ctx, APPROVE);
  const { setId, accept } = previewActEditsSchema.parse(input);
  const approver = actingUser(ctx, APPROVE);
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const set = await sentSet(tx, setId);
    const act = await openAct(tx, set.statementId);
    const people = { requestId: ctx.requestId, proposer: set.sentBy!, approver };
    const { accepted } = split(set, accept);
    const after = await previewEdits(tx, { act, edits: accepted, people, setId, now: clock(deps) });
    return { netBani: String(after.netBani), totalBani: String(after.totalBani) };
  });
}

type ApproveItem = z.output<typeof approveActEditsSchema>["items"][number];

interface Decided {
  proposer: string;
  month: string;
  approved: boolean;
  returned: boolean;
}

/** Applies one set in one transaction: all accepted edits and the new act, or nothing. */
async function approveOne(
  db: Db,
  ctx: ActorContext,
  item: ApproveItem,
  now: Date,
): Promise<Decided> {
  const by = actingUser(ctx, APPROVE);
  return db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const set = await sentSet(tx, item.setId, item.version);
    if ((set.sentBy === by || set.editors.includes(by)) && !can(ctx, DIRECT)) {
      throw new Conflict("act_edit_own");
    }
    const act = await openAct(tx, set.statementId);
    if (!act.hasDraft) throw new Conflict("not_draft");
    const { accepted, refused } = split(set, item.accept);
    if (refused.length > 0 && (item.note ?? "").length < 3) {
      throw new ValidationFailed([{ path: "note", code: "required" }]);
    }
    const people = { requestId: ctx.requestId, proposer: set.sentBy!, approver: by };
    const [before] = await selectActRows(tx, { statementIds: [act.statementId] });
    const after = await applyEdits(
      tx,
      { act, edits: accepted, people, setId: set.id, now },
      { preview: false },
    );
    // The data moved since the approver looked: show the new total, apply nothing.
    if (after.totalBani !== BigInt(item.expectedTotalBani)) {
      throw new Conflict("act_edit_total_changed");
    }
    const note = item.note ?? null;
    await updateActEditSet(tx, set, {
      status: "applied",
      edits: accepted,
      netBani: after.netBani,
      totalBani: after.totalBani,
      decidedBy: by,
      decidedAt: now,
      decisionNote: note,
      updatedAt: now,
    });
    if (refused.length > 0) await returnRest(tx, set, refused, { by, now, note: note! });
    await recordAudit(tx, ctx, {
      action: "billing.act_edit.approve",
      entityType: "statement",
      entityId: act.statementId,
      before: { setId: set.id, totalBani: String(before!.draft!.totalBani) },
      after: {
        proposedBy: set.sentBy,
        applied: accepted,
        returned: refused.length,
        totalBani: String(after.totalBani),
      },
      ...(note ? { reason: note } : {}),
    });
    return {
      proposer: set.sentBy!,
      month: act.month,
      approved: true,
      returned: refused.length > 0,
    };
  });
}

/** The edits not accepted, as their own returned set the accountant can take up again. */
async function returnRest(
  tx: Tx,
  set: ActEditSetRow,
  refused: StoredEdit[],
  decision: { by: string; now: Date; note: string },
) {
  await insertActEditSet(tx, {
    id: newId(),
    statementId: set.statementId,
    status: "returned",
    edits: refused,
    comment: set.comment,
    beforeNetBani: set.beforeNetBani,
    beforeTotalBani: set.beforeTotalBani,
    netBani: set.netBani,
    totalBani: set.totalBani,
    createdBy: set.createdBy,
    editors: set.editors,
    createdAt: decision.now,
    updatedAt: decision.now,
    sentBy: set.sentBy,
    sentAt: set.sentAt,
    decidedBy: decision.by,
    decidedAt: decision.now,
    decisionNote: decision.note,
  });
}

/** One retry when Postgres broke a deadlock with a register or servicing change. */
async function approveWithRetry(db: Db, ctx: ActorContext, item: ApproveItem, now: Date) {
  try {
    return await approveOne(db, ctx, item, now);
  } catch (error) {
    if (postgresError(error)?.code !== "40P01") throw error;
    return approveOne(db, ctx, item, now);
  }
}

export interface ApproveActEditsResult {
  approved: string[];
  /** Not applied, each with the problem's code; the others went through. */
  refused: { setId: string; code: string }[];
}

/** Applies the listed sets one by one: one that no longer fits doesn't hold back the rest. */
export async function approveActEdits(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof approveActEditsSchema>,
  deps: ActEditDeps = {},
): Promise<ApproveActEditsResult> {
  authorize(ctx, APPROVE);
  const { items } = approveActEditsSchema.parse(input);
  const now = clock(deps);
  const result: ApproveActEditsResult = { approved: [], refused: [] };
  const decided: Decided[] = [];
  for (const item of items) {
    try {
      decided.push(await approveWithRetry(db, ctx, item, now));
      result.approved.push(item.setId);
    } catch (error) {
      result.refused.push({ setId: item.setId, code: refusalCode(error, item.setId) });
    }
  }
  await notifyDecided(db, ctx, decided);
  return result;
}

/** Sends a whole set back with a reason; nothing changes. */
export async function returnActEdits(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof returnActEditsSchema>,
  deps: ActEditDeps = {},
): Promise<void> {
  authorize(ctx, APPROVE);
  const { setId, version, note } = returnActEditsSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  const now = clock(deps);
  await db.transaction(async (tx) => {
    await lockPeriodsExclusive(tx);
    const set = await sentSet(tx, setId, version);
    await updateActEditSet(tx, set, {
      status: "returned",
      decidedBy: by,
      decidedAt: now,
      decisionNote: note,
      updatedAt: now,
    });
    await recordAudit(tx, ctx, {
      action: "billing.act_edit.return",
      entityType: "statement",
      entityId: set.statementId,
      before: { setId, status: "sent" },
      after: { status: "returned", proposedBy: set.sentBy },
      reason: note,
    });
    const [row] = await selectActRows(tx, { statementIds: [set.statementId] });
    await notifyDecided(tx, ctx, [
      { proposer: set.sentBy!, month: row!.month, approved: false, returned: true },
    ]);
  });
}

/** One notice per proposer and month, however many acts were decided. */
async function notifyDecided(db: DbExecutor, ctx: ActorContext, decided: readonly Decided[]) {
  const groups = new Map<string, Decided[]>();
  for (const d of decided) {
    const key = `${d.proposer}:${d.month}`;
    groups.set(key, [...(groups.get(key) ?? []), d]);
  }
  // Telling the proposer needs the proposer's right, which the approver lacks.
  const by = actingUser(ctx, APPROVE);
  const notifier = systemActor("worker:billing.act-edits", [WRITE], {
    requestId: ctx.requestId,
    onBehalfOf: by,
  });
  for (const [first, ...rest] of groups.values()) {
    const all = [first!, ...rest];
    if (first!.proposer === by) continue;
    await notifyUsers(db, notifier, {
      template: "billing.act_edits.decided",
      userIds: [first!.proposer],
      data: {
        month: first!.month,
        approved: all.filter((d) => d.approved).length,
        returned: all.filter((d) => d.returned).length,
      },
    });
  }
}
