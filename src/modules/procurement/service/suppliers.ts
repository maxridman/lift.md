import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import {
  insertSupplier,
  selectSupplier,
  selectSuppliers,
  type SupplierRow,
  updateSupplierRow,
} from "../db/requests";
import {
  createSupplierSchema,
  listSuppliersSchema,
  supplierIdSchema,
  updateSupplierSchema,
} from "../schemas";

/**
 * Suppliers (M4 phase 5, ADR-058): just enough to say who an order went
 * to. Archived, never deleted; changes need procurement.manage.
 */
export type Supplier = SupplierRow;

export interface Deps {
  now?: () => Date;
}
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "procurement.read" as const;
const MANAGE = "procurement.manage" as const;

async function mapSupplierConflicts<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const pg = postgresError(error);
    if (pg?.code === "23505" && pg.constraint === "supplier_idno_uq") {
      throw new Conflict("supplier_idno_taken", [{ path: "idno", code: "supplier_idno_taken" }]);
    }
    throw error;
  }
}

export async function createSupplier(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createSupplierSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, MANAGE);
  const data = createSupplierSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const id = newId();
  const at = clock(deps);
  await mapSupplierConflicts(() =>
    db.transaction(async (tx) => {
      await insertSupplier(tx, {
        id,
        ...data,
        createdBy: by,
        createdAt: at,
        updatedBy: by,
        updatedAt: at,
      });
      await recordAudit(tx, ctx, {
        action: "procurement.supplier.create",
        entityType: "supplier",
        entityId: id,
        before: null,
        after: { name: data.name, idno: data.idno },
      });
    }),
  );
  return { id };
}

export async function updateSupplier(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateSupplierSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const { id, version, ...data } = updateSupplierSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await mapSupplierConflicts(() =>
    db.transaction(async (tx) => {
      const old = await selectSupplier(tx, id, { lock: true });
      if (!old) throw new NotFound();
      if (old.version !== version) throw new Conflict("stale_supplier");
      if (old.archivedAt) throw new Conflict("supplier_archived");
      const keys = Object.keys(data) as (keyof typeof data)[];
      const changed = keys.filter((k) => data[k] !== old[k]);
      if (changed.length === 0) return;
      await updateSupplierRow(tx, id, data, by, at);
      await recordAudit(tx, ctx, {
        action: "procurement.supplier.update",
        entityType: "supplier",
        entityId: id,
        before: Object.fromEntries(changed.map((k) => [k, old[k]])),
        after: Object.fromEntries(changed.map((k) => [k, data[k]])),
      });
    }),
  );
}

export async function archiveSupplier(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof supplierIdSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const { id } = supplierIdSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const old = await selectSupplier(tx, id, { lock: true });
    if (!old) throw new NotFound();
    if (old.archivedAt) throw new Conflict("already_archived");
    await updateSupplierRow(tx, id, { archivedAt: at }, by, at);
    await recordAudit(tx, ctx, {
      action: "procurement.supplier.archive",
      entityType: "supplier",
      entityId: id,
      before: { archivedAt: null },
      after: { archivedAt: at.toISOString() },
    });
  });
}

export async function listSuppliers(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listSuppliersSchema> = {},
): Promise<Supplier[]> {
  authorize(ctx, READ);
  const data = listSuppliersSchema.parse(input);
  return selectSuppliers(db, data);
}

export async function getSupplier(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof supplierIdSchema>,
): Promise<Supplier> {
  authorize(ctx, READ);
  const { id } = supplierIdSchema.parse(input);
  const row = await selectSupplier(db, id);
  if (!row) throw new NotFound();
  return row;
}
