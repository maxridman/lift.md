import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { type Db, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import {
  insertManualReceivable,
  insertReceivableType,
  markReceivableVoided,
  type OpenItemRow,
  type ReceivableTypeRow,
  selectManualReceivable,
  OPEN_ITEMS_LIMIT,
  selectOpenItems,
  selectReceivableType,
  selectReceivableTypes,
  updateReceivableTypeRow,
} from "../db/receivables";
import {
  addReceivableSchema,
  createReceivableTypeSchema,
  listOpenItemsSchema,
  updateReceivableTypeSchema,
  voidReceivableSchema,
} from "../schemas";
import { actingUser } from "./generate";

/**
 * Receivables added by hand and their types (CRM revision 1, remarks 9 and
 * 10, ADR-074). The Accountant records them (`billing.payment.write`); the
 * Accountant and the Admin manage the type list
 * (`billing.receivable_type.manage`).
 */
const WRITE = "billing.payment.write" as const;
const READ = "billing.read" as const;
const MANAGE = "billing.receivable_type.manage" as const;

type Deps = { now?: () => Date };

/** Built-in types that label statements; they cannot be archived. */
const STATEMENT_TYPE_CODES = new Set(["maintenance", "project_contract"]);
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export type ReceivableType = ReceivableTypeRow;

/** The type list, archived ones included (they still label old items). */
export async function listReceivableTypes(db: Db, ctx: ActorContext): Promise<ReceivableType[]> {
  if (!can(ctx, MANAGE)) authorize(ctx, READ);
  return selectReceivableTypes(db);
}

const nameTaken = (error: unknown): never => {
  const pg = postgresError(error);
  if (pg?.code === "23505" && pg.constraint === "receivable_type_name_uq") {
    throw new Conflict("type_name_taken", [{ path: "name", code: "nameTaken" }]);
  }
  throw error;
};

export async function createReceivableType(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createReceivableTypeSchema>,
  deps: Deps = {},
): Promise<{ typeId: string }> {
  authorize(ctx, MANAGE);
  const data = createReceivableTypeSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  return db
    .transaction(async (tx) => {
      const typeId = newId();
      await insertReceivableType(tx, {
        id: typeId,
        name: data.name,
        createdAt: at,
        updatedAt: at,
        createdBy: by,
        updatedBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "billing.receivable_type.create",
        entityType: "receivable_type",
        entityId: typeId,
        before: null,
        after: { name: data.name },
      });
      return { typeId };
    })
    .catch(nameTaken);
}

/** Renames a type or archives it (an archived type is no longer offered). */
export async function updateReceivableType(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateReceivableTypeSchema>,
  deps: Deps = {},
): Promise<{ typeId: string }> {
  authorize(ctx, MANAGE);
  const data = updateReceivableTypeSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  return db
    .transaction(async (tx) => {
      const before = await selectReceivableType(tx, data.typeId);
      if (!before) throw new NotFound();
      // Statements map onto these two (ADR-074); archiving them would hide that.
      if (data.archived && STATEMENT_TYPE_CODES.has(before.code ?? ""))
        throw new Conflict("type_in_use", [{ path: "archived", code: "builtIn" }]);
      const archivedAt = data.archived ? (before.archivedAt ?? at) : null;
      await updateReceivableTypeRow(tx, data.typeId, {
        name: data.name,
        archivedAt,
        updatedAt: at,
        updatedBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "billing.receivable_type.update",
        entityType: "receivable_type",
        entityId: data.typeId,
        before: { name: before.name, archived: before.archivedAt !== null },
        after: { name: data.name, archived: data.archived },
      });
      return { typeId: data.typeId };
    })
    .catch(nameTaken);
}

/** Records money a client owes that no statement bills. */
export async function addReceivable(
  db: Db | Tx,
  ctx: ActorContext,
  input: z.input<typeof addReceivableSchema>,
  deps: Deps = {},
): Promise<{ receivableId: string }> {
  authorize(ctx, WRITE);
  const data = addReceivableSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  if (data.issueDate > todayInChisinau(at)) {
    throw new Conflict("issued_in_future", [{ path: "issueDate", code: "issuedInFuture" }]);
  }
  return db
    .transaction(async (tx) => {
      const type = await selectReceivableType(tx, data.typeId);
      if (!type || type.archivedAt) {
        throw new Conflict("unknown_type", [{ path: "typeId", code: "unknownType" }]);
      }
      const receivableId = newId();
      await insertManualReceivable(tx, {
        id: receivableId,
        clientId: data.clientId,
        typeId: data.typeId,
        description: data.description,
        amountBani: data.amountBani,
        issueDate: data.issueDate,
        dueDate: data.dueDate,
        createdAt: at,
        updatedAt: at,
        createdBy: by,
        updatedBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "billing.receivable.add",
        entityType: "manual_receivable",
        entityId: receivableId,
        before: null,
        after: {
          clientId: data.clientId,
          typeId: data.typeId,
          description: data.description,
          amountBani: String(data.amountBani),
          issueDate: data.issueDate,
          dueDate: data.dueDate,
        },
      });
      return { receivableId };
    })
    .catch((error: unknown) => {
      const pg = postgresError(error);
      if (pg?.code === "23503" && pg.constraint === "manual_receivable_client_fk") {
        throw new NotFound();
      }
      throw error;
    });
}

/**
 * Voids a receivable added by mistake, with a reason. Payments applied to it
 * must be taken off first (`receivable_paid`), so no money moves silently.
 */
export async function voidReceivable(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof voidReceivableSchema>,
  deps: Deps = {},
): Promise<{ receivableId: string }> {
  authorize(ctx, WRITE);
  const data = voidReceivableSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const r = await selectManualReceivable(tx, data.receivableId, true);
    if (!r) throw new NotFound();
    if (r.voidedAt) throw new Conflict("receivable_voided");
    if (r.paidBani > 0n) throw new Conflict("receivable_paid");
    await markReceivableVoided(tx, r.id, by, at, data.reason);
    await recordAudit(tx, ctx, {
      action: "billing.receivable.void",
      entityType: "manual_receivable",
      entityId: r.id,
      before: { amountBani: String(r.amountBani), description: r.description },
      after: { voided: true },
      reason: data.reason,
    });
    return { receivableId: r.id };
  });
}

export type OpenItem = OpenItemRow & { outstandingBani: bigint; overdue: boolean };

/**
 * What is still owed, itemized (statements and receivables added by hand),
 * filtered by type and by issue date. `billing.read`.
 */
export async function listOpenItems(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listOpenItemsSchema> = {},
  deps: Deps = {},
): Promise<{ items: OpenItem[]; truncated: boolean }> {
  authorize(ctx, READ);
  const f = listOpenItemsSchema.parse(input);
  const today = todayInChisinau(clock(deps));
  const rows = await selectOpenItems(db, f);
  const items = rows.slice(0, OPEN_ITEMS_LIMIT).map((r) => ({
    ...r,
    outstandingBani: r.totalBani - r.paidBani,
    overdue: r.dueDate !== null && r.dueDate < today,
  }));
  return { items, truncated: rows.length > OPEN_ITEMS_LIMIT };
}
