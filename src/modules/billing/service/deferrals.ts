import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { assertAttachable, type UploadPolicy } from "@/modules/documents";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { type Db, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import {
  type DeferralRow,
  decideDeferralRow,
  insertDeferral,
  lockStatement,
  selectDeferral,
  selectDeferrals,
  selectItem,
  selectItemLabels,
} from "../db/deferrals";
import { decideDeferralSchema, listDeferralsSchema, requestDeferralSchema } from "../schemas";

/**
 * Renegotiated due dates (CRM revision 2 PR H, ADR-085). A client asks to
 * pay an unpaid statement or receivable later; someone who records
 * deferrals (`billing.deferral.write`) logs the request with the new date,
 * a reason and optionally the client's letter, and an approver
 * (`billing.deferral.approve`) accepts or refuses it. Only an approved
 * deferral moves the item's effective due date (billing.v_item), so the
 * debtors aging follows it; the item keeps its own date and every request
 * stays in the history.
 */
const READ = "billing.read" as const;
const WRITE = "billing.deferral.write" as const;
const APPROVE = "billing.deferral.approve" as const;
const HISTORY_LIMIT = 200;
/** One request per item waits at a time (migration 0084). */
const OPEN_REQUEST_INDEXES = new Set([
  "due_deferral_statement_open_uq",
  "due_deferral_receivable_open_uq",
]);

type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

/** A client's deferral request letter (documents, ADR-022). */
export const BILLING_FILES: UploadPolicy = {
  ownerModule: "billing",
  permission: WRITE,
  allowedTypes: ["pdf", "jpg", "png", "webp", "heic"],
};

/** A deferral with what it moves: the statement's number or the receivable's description. */
export type Deferral = DeferralRow & { kind: "statement" | "receivable"; itemLabel: string | null };

export async function requestDeferral(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof requestDeferralSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, WRITE);
  const data = requestDeferralSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const now = clock(deps);
  try {
    return await db.transaction(async (tx) => {
      // A split of the act (ADR-115) takes this lock too: the request sees it or blocks it.
      if (data.kind === "statement") await lockStatement(tx, data.id);
      const item = await selectItem(tx, data.kind, data.id);
      if (!item) throw new NotFound();
      if (item.paidBani >= item.totalBani) throw new Conflict("item_paid");
      // Only an issued item has a due date to move.
      if (!item.dueDate) throw new Conflict("item_not_issued");
      if (data.toDue <= item.dueDate) {
        throw new Conflict("due_not_later", [{ path: "toDue", code: "due_not_later" }]);
      }
      if (data.fileIds.length) {
        await assertAttachable(tx, ctx, { fileIds: data.fileIds }, BILLING_FILES);
      }
      const id = newId();
      const fileId = data.fileIds[0] ?? null;
      await insertDeferral(tx, {
        id,
        clientId: item.clientId,
        statementId: item.kind === "statement" ? item.id : null,
        receivableId: item.kind === "receivable" ? item.id : null,
        fromDue: item.dueDate,
        toDue: data.toDue,
        reason: data.reason,
        fileId,
        requestedBy: by,
        requestedAt: now,
      });
      await recordAudit(tx, ctx, {
        action: "billing.deferral.request",
        entityType: item.kind,
        entityId: item.id,
        before: { dueDate: item.dueDate },
        after: { deferralId: id, toDue: data.toDue, fileId },
        reason: data.reason,
      });
      return { id };
    });
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23505" && pg.constraint && OPEN_REQUEST_INDEXES.has(pg.constraint)) {
      throw new Conflict("deferral_pending");
    }
    throw error;
  }
}

export async function decideDeferral(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof decideDeferralSchema>,
  deps: Deps = {},
): Promise<{ id: string; status: "approved" | "rejected" }> {
  authorize(ctx, APPROVE);
  const data = decideDeferralSchema.parse(input);
  const by = actingUser(ctx, APPROVE);
  const now = clock(deps);
  return db.transaction(async (tx) => {
    const row = await selectDeferral(tx, data.id, { lock: true });
    if (!row) throw new NotFound();
    if (row.version !== data.version) throw new Conflict("stale_deferral");
    if (row.status !== "requested") throw new Conflict("deferral_decided");
    if (data.decision === "approved") {
      // Paid or voided while it waited: there is nothing left to defer.
      const kind = row.statementId ? "statement" : "receivable";
      const item = await selectItem(tx, kind, row.statementId ?? row.receivableId ?? row.id);
      if (!item || item.paidBani >= item.totalBani) throw new Conflict("item_paid");
    }
    await decideDeferralRow(tx, row.id, {
      status: data.decision,
      decidedBy: by,
      decidedAt: now,
      note: data.note,
    });
    const kind = row.statementId ? "statement" : "receivable";
    await recordAudit(tx, ctx, {
      action: data.decision === "approved" ? "billing.deferral.approve" : "billing.deferral.reject",
      entityType: kind,
      entityId: row.statementId ?? row.receivableId ?? row.id,
      before: { deferralId: row.id, status: row.status, dueDate: row.fromDue },
      after: { status: data.decision, toDue: row.toDue },
      reason: data.note ?? undefined,
    });
    return { id: row.id, status: data.decision };
  });
}

/** A client's deferral history, or the requests still waiting (newest first). */
export async function listDeferrals(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listDeferralsSchema> = {},
): Promise<Deferral[]> {
  authorize(ctx, READ);
  const f = listDeferralsSchema.parse(input);
  const rows = await selectDeferrals(db, { ...f, limit: HISTORY_LIMIT });
  const itemId = (r: DeferralRow) => r.statementId ?? r.receivableId ?? r.id;
  const labels = await selectItemLabels(db, [...new Set(rows.map(itemId))]);
  return rows.map((r) => ({
    ...r,
    kind: r.statementId ? "statement" : "receivable",
    itemLabel: labels.get(itemId(r)) ?? null,
  }));
}
