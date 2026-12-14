import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { type Db, postgresError, type Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { toDecimalLei } from "@/platform/money";
import { writeWorkbook } from "@/platform/spreadsheet";
import { Conflict, NotFound } from "@/platform/problem";

import {
  insertAllocations,
  insertPayment,
  lockStatements,
  markPaymentVoided,
  type MatchableStatement,
  type OpenStatement,
  type PaymentRow,
  type StatementSource,
  type ReceivableRow,
  reverseAllocations,
  selectAllocatedStatementIds,
  selectActiveBankPayment,
  selectAllocation,
  selectBilledClientIds,
  selectClientStatements,
  selectMatchableStatements,
  selectOpenStatements,
  selectPaidMismatches,
  selectPayment,
  selectPaymentAllocations,
  selectPayments,
  selectReceivables,
} from "../db/payments";
import {
  lockReceivables,
  type OpenReceivable,
  selectAllocatedReceivableIds,
  selectOpenReceivables,
  selectReceivableType,
} from "../db/receivables";
import {
  allocatePaymentSchema,
  clientAccountSchema,
  listPaymentsSchema,
  matchableStatementsSchema,
  recordBankPaymentSchema,
  recordPaymentSchema,
  reverseAllocationSchema,
  voidBankPaymentSchema,
  voidPaymentSchema,
} from "../schemas";
import { actingUser } from "./generate";

const WRITE = "billing.payment.write" as const;
const READ = "billing.read" as const;
const RECEIVABLES = "billing.receivables.read" as const;

type Allocate = z.output<typeof recordPaymentSchema>["allocate"];
type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

/** What one allocation pays: an approved statement or a receivable added by hand. */
export type AllocationPlan =
  { statementId: string; amountBani: bigint } | { receivableId: string; amountBani: bigint };

/** An open item to pay: a statement unless `kind` says receivable. */
export interface PlannableItem {
  id: string;
  kind?: "statement" | "receivable";
  totalBani: bigint;
  paidBani: bigint;
}

const planEntry = (item: PlannableItem, amountBani: bigint): AllocationPlan =>
  item.kind === "receivable"
    ? { receivableId: item.id, amountBani }
    : { statementId: item.id, amountBani };

/**
 * Pure: splits `available` over open items in the given order (oldest due
 * first), each up to what it still owes. What is left stays on the payment
 * as credit.
 */
export function planOldestFirst(
  available: bigint,
  open: readonly PlannableItem[],
): AllocationPlan[] {
  const plan: AllocationPlan[] = [];
  let left = available;
  for (const item of open) {
    if (left <= 0n) break;
    const owed = item.totalBani - item.paidBani;
    if (owed <= 0n) continue;
    const take = owed < left ? owed : left;
    plan.push(planEntry(item, take));
    left -= take;
  }
  return plan;
}

/**
 * Pure: statements and receivables in one oldest-due-first order. A
 * statement without a due date goes last, as in `selectOpenStatements`.
 */
export function mergeOpenItems(
  statements: readonly OpenStatement[],
  receivables: readonly OpenReceivable[],
): (PlannableItem & { dueDate: string | null })[] {
  const items = [
    ...statements.map((s, i) => ({ ...s, kind: "statement" as const, order: i })),
    ...receivables.map((r, i) => ({ ...r, kind: "receivable" as const, order: i })),
  ];
  return items.toSorted((a, b) => {
    if (a.dueDate !== b.dueDate) {
      if (a.dueDate === null) return 1;
      if (b.dueDate === null) return -1;
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    if (a.kind !== b.kind) return a.kind === "statement" ? -1 : 1;
    return a.order - b.order;
  });
}

/**
 * Which open items a payment "against" a type may pay (ADR-074): statements
 * have a derived type (servicing month = Maintenance, sales milestone =
 * Project Contract); receivables added by hand carry theirs. No type: all.
 */
async function againstScope(
  tx: Tx,
  typeId: string | null | undefined,
): Promise<{ statements: StatementSource | "all" | "none"; receivableTypeId?: string }> {
  if (!typeId) return { statements: "all" };
  const type = await selectReceivableType(tx, typeId);
  if (!type || type.archivedAt !== null)
    throw new Conflict("allocation_refused", [{ path: "againstTypeId", code: "unknown_type" }]);
  const statements =
    type.code === "maintenance"
      ? "period"
      : type.code === "project_contract"
        ? "milestone"
        : "none";
  return { statements, receivableTypeId: typeId };
}

/**
 * Applies `allocate` to a locked payment: checks the statements and
 * receivables belong to the payment's client, are open and still owe at
 * least the amount, and that the payment has enough left. Oldest-first pays
 * only items of the payment's "against" type when it has one; an explicit
 * list is the accountant's own pick and is applied as listed. Lock order
 * (ADR-055, ADR-074): the payment, then statements, then receivables; this
 * function takes all three.
 */
async function applyAllocations(
  tx: Tx,
  ctx: ActorContext,
  p: { id: string; clientId: string; againstTypeId?: string | null },
  allocate: Exclude<Allocate, "none">,
  by: string,
  at: Date,
): Promise<AllocationPlan[]> {
  const locked = await selectPayment(tx, p.id, true);
  if (!locked) throw new NotFound();
  if (locked.voidedAt) throw new Conflict("payment_voided");
  const available = locked.amountBani - locked.allocatedBani;
  let plan: AllocationPlan[];
  if (allocate === "oldest") {
    const scope = await againstScope(tx, p.againstTypeId ?? locked.receivableTypeId);
    const statements =
      scope.statements === "none"
        ? []
        : await selectOpenStatements(tx, p.clientId, {
            lock: true,
            source: scope.statements === "all" ? undefined : scope.statements,
          });
    const receivables = await selectOpenReceivables(tx, p.clientId, {
      lock: true,
      typeId: scope.receivableTypeId,
    });
    plan = planOldestFirst(available, mergeOpenItems(statements, receivables));
  } else {
    plan = await checkedList(tx, p.clientId, allocate, available);
  }
  if (plan.length === 0) return plan;
  await insertAllocations(
    tx,
    plan.map((a) => ({
      id: newId(),
      paymentId: p.id,
      statementId: "statementId" in a ? a.statementId : null,
      receivableId: "receivableId" in a ? a.receivableId : null,
      clientId: p.clientId,
      amountBani: a.amountBani,
      allocatedBy: by,
      createdAt: at,
    })),
  );
  await recordAudit(tx, ctx, {
    action: "billing.payment.allocate",
    entityType: "payment",
    entityId: p.id,
    before: null,
    after: { allocations: plan.map((a) => ({ ...a, amountBani: String(a.amountBani) })) },
  });
  return plan;
}

/** The listed allocations, checked against the client's open items (locked). */
async function checkedList(
  tx: Tx,
  clientId: string,
  list: Exclude<Allocate, "none" | "oldest">,
  available: bigint,
): Promise<AllocationPlan[]> {
  const statementIds = list.flatMap((a) => ("statementId" in a ? [a.statementId] : []));
  const receivableIds = list.flatMap((a) => ("receivableId" in a ? [a.receivableId] : []));
  const statements =
    statementIds.length > 0
      ? await selectOpenStatements(tx, clientId, { ids: statementIds, lock: true })
      : [];
  const receivables =
    receivableIds.length > 0
      ? await selectOpenReceivables(tx, clientId, { ids: receivableIds, lock: true })
      : [];
  const owed = new Map<string, bigint>([
    ...statements.map((s) => [`s:${s.id}`, s.totalBani - s.paidBani] as const),
    ...receivables.map((r) => [`r:${r.id}`, r.totalBani - r.paidBani] as const),
  ]);
  const errors: { path: string; code: string }[] = [];
  list.forEach((a, i) => {
    const [key, path] =
      "statementId" in a
        ? [`s:${a.statementId}`, `allocate.${i}.statementId`]
        : [`r:${a.receivableId}`, `allocate.${i}.receivableId`];
    const left = owed.get(key);
    if (left === undefined) {
      errors.push({
        path,
        code: "statementId" in a ? "statement_not_open" : "receivable_not_open",
      });
    } else if (a.amountBani > left) {
      errors.push({ path: `allocate.${i}.amountBani`, code: "over_outstanding" });
    }
  });
  if (errors.length > 0) throw new Conflict("allocation_refused", errors);
  const total = list.reduce((sum, a) => sum + a.amountBani, 0n);
  if (total > available) throw new Conflict("over_allocated");
  return list.map((a) =>
    "statementId" in a
      ? { statementId: a.statementId, amountBani: a.amountBani }
      : { receivableId: a.receivableId, amountBani: a.amountBani },
  );
}

/**
 * Records money received from a client and, by default, applies it to the
 * client's oldest open statements. The action carries an idempotency key,
 * so a double submit records one payment.
 */
export async function recordPayment(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof recordPaymentSchema>,
  deps: Deps = {},
): Promise<{ paymentId: string; allocated: AllocationPlan[] }> {
  authorize(ctx, WRITE);
  const data = recordPaymentSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  if (data.receivedOn > todayInChisinau(at)) {
    throw new Conflict("received_in_future", [{ path: "receivedOn", code: "receivedInFuture" }]);
  }
  return db
    .transaction(async (tx) => {
      const paymentId = newId();
      await insertPayment(tx, {
        id: paymentId,
        clientId: data.clientId,
        receivedOn: data.receivedOn,
        amountBani: data.amountBani,
        method: data.method,
        reference: data.reference ?? null,
        receivableTypeId: data.againstTypeId ?? null,
        recordedBy: by,
        createdAt: at,
      });
      await recordAudit(tx, ctx, {
        action: "billing.payment.record",
        entityType: "payment",
        entityId: paymentId,
        before: null,
        after: {
          clientId: data.clientId,
          receivedOn: data.receivedOn,
          amountBani: String(data.amountBani),
          method: data.method,
          reference: data.reference ?? null,
          againstTypeId: data.againstTypeId ?? null,
        },
      });
      const allocated =
        data.allocate === "none"
          ? []
          : await applyAllocations(
              tx,
              ctx,
              { id: paymentId, clientId: data.clientId, againstTypeId: data.againstTypeId },
              data.allocate,
              by,
              at,
            );
      return { paymentId, allocated };
    })
    .catch((error: unknown) => {
      const pg = postgresError(error);
      // An unknown client id fails the foreign key: report it as not found.
      if (pg?.code === "23503" && pg.constraint === "payment_client_fk") throw new NotFound();
      if (
        pg?.code === "23503" &&
        pg.constraint === "payment_receivable_type_id_receivable_type_id_fk"
      ) {
        throw new Conflict("allocation_refused", [{ path: "againstTypeId", code: "unknown_type" }]);
      }
      throw error;
    });
}

/**
 * Records the payment a matched bank line brings (M3, ADR-057): source
 * `bank_feed`, method bank transfer, applied as asked. Idempotent per line:
 * while the line's payment is not voided, a repeat returns it unchanged (and
 * a different client is `already_matched`). Run it inside the bank's
 * transaction, which holds the bank line's lock (lock order: bank line,
 * payment, statements).
 */
export async function recordBankPayment(
  db: Db | Tx,
  ctx: ActorContext,
  input: z.input<typeof recordBankPaymentSchema>,
  deps: Deps = {},
): Promise<{ paymentId: string; allocated: AllocationPlan[]; created: boolean }> {
  authorize(ctx, WRITE);
  const data = recordBankPaymentSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db
    .transaction(async (tx) => {
      const existing = await selectActiveBankPayment(tx, data.bankTransactionId);
      if (existing) {
        if (existing.clientId !== data.clientId) throw new Conflict("already_matched");
        return { paymentId: existing.id, allocated: [], created: false };
      }
      const paymentId = newId();
      await insertPayment(tx, {
        id: paymentId,
        clientId: data.clientId,
        receivedOn: data.receivedOn,
        amountBani: data.amountBani,
        method: "bank_transfer",
        reference: data.reference ?? null,
        source: "bank_feed",
        bankTransactionId: data.bankTransactionId,
        recordedBy: by,
        createdAt: at,
      });
      await recordAudit(tx, ctx, {
        action: "billing.payment.record",
        entityType: "payment",
        entityId: paymentId,
        before: null,
        after: {
          clientId: data.clientId,
          receivedOn: data.receivedOn,
          amountBani: String(data.amountBani),
          method: "bank_transfer",
          source: "bank_feed",
          bankTransactionId: data.bankTransactionId,
        },
      });
      const allocated =
        data.allocate === "none"
          ? []
          : await applyAllocations(
              tx,
              ctx,
              { id: paymentId, clientId: data.clientId },
              data.allocate,
              by,
              at,
            );
      return { paymentId, allocated, created: true };
    })
    .catch((error: unknown) => {
      const pg = postgresError(error);
      if (pg?.code === "23503" && pg.constraint === "payment_client_fk") throw new NotFound();
      if (pg?.code === "23505" && pg.constraint === "payment_bank_tx_active_uq") {
        throw new Conflict("already_matched");
      }
      throw error;
    });
}

/**
 * Statements bank matching looks at (M3): quoted by number or e-Factura
 * number (paid ones included) and the open ones of the listed clients.
 */
export async function findStatementsForMatching(
  db: Db | Tx,
  ctx: ActorContext,
  input: z.input<typeof matchableStatementsSchema>,
): Promise<MatchableStatement[]> {
  authorize(ctx, READ);
  const data = matchableStatementsSchema.parse(input);
  return selectMatchableStatements(db, data);
}

/** Applies what is left of a payment, oldest first or to the listed statements. */
export async function allocatePayment(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof allocatePaymentSchema>,
  deps: Deps = {},
): Promise<{ allocated: AllocationPlan[] }> {
  authorize(ctx, WRITE);
  const data = allocatePaymentSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const p = await selectPayment(tx, data.paymentId);
    if (!p) throw new NotFound();
    if (!p.clientId) throw new Conflict("payment_unidentified");
    if (p.voidedAt) throw new Conflict("payment_voided");
    const allocated = await applyAllocations(
      tx,
      ctx,
      { id: p.id, clientId: p.clientId },
      data.allocate,
      by,
      at,
    );
    return { allocated };
  });
}

/** Takes an allocation back; the amount returns to the payment as credit. */
export async function reverseAllocation(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof reverseAllocationSchema>,
  deps: Deps = {},
): Promise<{ paymentId: string }> {
  authorize(ctx, WRITE);
  const data = reverseAllocationSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const a = await selectAllocation(tx, data.allocationId);
    if (!a) throw new NotFound();
    await selectPayment(tx, a.paymentId, true);
    if (a.statementId) await lockStatements(tx, [a.statementId]);
    if (a.receivableId) await lockReceivables(tx, [a.receivableId]);
    if ((await reverseAllocations(tx, { id: a.id }, by, at)) === 0) {
      throw new Conflict("already_reversed");
    }
    await recordAudit(tx, ctx, {
      action: "billing.payment.reverse_allocation",
      entityType: "payment",
      entityId: a.paymentId,
      before: {
        allocationId: a.id,
        statementId: a.statementId,
        receivableId: a.receivableId,
        amountBani: String(a.amountBani),
      },
      after: null,
      reason: data.reason,
    });
    return { paymentId: a.paymentId };
  });
}

/** Voids a locked payment and reverses its allocations, audited with the reason. */
async function voidLocked(
  tx: Tx,
  ctx: ActorContext,
  p: { id: string; amountBani: bigint; allocatedBani: bigint },
  reason: string,
  by: string,
  at: Date,
): Promise<number> {
  // Read after the payment lock: no allocation can be added to it any more.
  await lockStatements(tx, await selectAllocatedStatementIds(tx, p.id));
  await lockReceivables(tx, await selectAllocatedReceivableIds(tx, p.id));
  const reversed = await reverseAllocations(tx, { paymentId: p.id }, by, at);
  await markPaymentVoided(tx, p.id, by, at, reason);
  await recordAudit(tx, ctx, {
    action: "billing.payment.void",
    entityType: "payment",
    entityId: p.id,
    before: { amountBani: String(p.amountBani), allocatedBani: String(p.allocatedBani) },
    after: { voided: true, reversedAllocations: reversed },
    reason,
  });
  return reversed;
}

/**
 * Voids a payment recorded by mistake, with a reason; its allocations are
 * reversed. A payment from a bank line is voided only by reversing the bank
 * match (`bank_payment`), so the line is free to be matched again.
 */
export async function voidPayment(
  db: Db | Tx,
  ctx: ActorContext,
  input: z.input<typeof voidPaymentSchema>,
  deps: Deps = {},
): Promise<{ reversed: number }> {
  authorize(ctx, WRITE);
  const data = voidPaymentSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const p = await selectPayment(tx, data.paymentId, true);
    if (!p) throw new NotFound();
    if (p.voidedAt) throw new Conflict("payment_voided");
    if (p.bankTransactionId) throw new Conflict("bank_payment");
    return { reversed: await voidLocked(tx, ctx, p, data.reason, by, at) };
  });
}

/**
 * Voids the live payment a bank line produced (bank `reverseMatch`, inside
 * its transaction holding the line's lock). None live: `payment_voided`.
 */
export async function voidBankPayment(
  db: Db | Tx,
  ctx: ActorContext,
  input: z.input<typeof voidBankPaymentSchema>,
  deps: Deps = {},
): Promise<{ paymentId: string; reversed: number }> {
  authorize(ctx, WRITE);
  const data = voidBankPaymentSchema.parse(input);
  const by = actingUser(ctx, WRITE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const live = await selectActiveBankPayment(tx, data.bankTransactionId);
    if (!live) throw new Conflict("payment_voided");
    const p = await selectPayment(tx, live.id, true);
    if (!p || p.voidedAt) throw new Conflict("payment_voided");
    return { paymentId: p.id, reversed: await voidLocked(tx, ctx, p, data.reason, by, at) };
  });
}

export type PaymentView = PaymentRow & { creditBani: bigint };

export async function listPayments(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listPaymentsSchema> = {},
): Promise<PaymentView[]> {
  authorize(ctx, READ);
  const f = listPaymentsSchema.parse(input);
  const rows = await selectPayments(db, f);
  return rows.map((p) => ({ ...p, creditBani: p.voidedAt ? 0n : p.amountBani - p.allocatedBani }));
}

export async function getPayment(db: Db, ctx: ActorContext, input: { paymentId: string }) {
  authorize(ctx, READ);
  const p = await selectPayment(db, input.paymentId);
  if (!p) throw new NotFound();
  const allocations = await selectPaymentAllocations(db, p.id);
  const live = p.clientId && !p.voidedAt ? p.clientId : null;
  const [open, openReceivables] = live
    ? await Promise.all([selectOpenStatements(db, live), selectOpenReceivables(db, live)])
    : [[] as OpenStatement[], [] as OpenReceivable[]];
  return {
    payment: { ...p, creditBani: p.voidedAt ? 0n : p.amountBani - p.allocatedBani },
    allocations,
    open,
    openReceivables,
  };
}

export type ReceivableView = ReceivableRow & { status: "overdue" | "open" | "credit" };

/**
 * Who owes what (ARCHITECTURE 5.7). `billing.read` or, for servicing,
 * `billing.receivables.read`: per client totals only, never statement lines.
 * Overdue is judged on the business date of `now`.
 */
export async function listReceivables(
  db: Db,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<{ today: string; rows: ReceivableView[] }> {
  if (!can(ctx, READ)) authorize(ctx, RECEIVABLES);
  const today = todayInChisinau(clock(deps));
  const rows = await selectReceivables(db, today);
  return {
    today,
    rows: rows.map((r) => ({
      ...r,
      status: r.overdueBani > 0n ? "overdue" : r.outstandingBani > 0n ? "open" : "credit",
    })),
  };
}

/** A client's account: approved statements with payment state, and payments. */
export async function getClientAccount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof clientAccountSchema>,
  deps: Deps = {},
) {
  authorize(ctx, READ);
  input = clientAccountSchema.parse(input);
  const today = todayInChisinau(clock(deps));
  const [statements, payments] = await Promise.all([
    selectClientStatements(db, input.clientId, 200),
    selectPayments(db, { clientId: input.clientId, limit: 200 }),
  ]);
  return {
    today,
    statements: statements.map((s) => ({
      ...s,
      overdue: s.paymentStatus !== "paid" && s.dueDate !== null && s.dueDate < today,
    })),
    payments: payments.map((p) => ({
      ...p,
      creditBani: p.voidedAt ? 0n : p.amountBani - p.allocatedBani,
    })),
  };
}

/**
 * Nightly check (worker): statements whose `paid_bani` no longer matches
 * their active allocations. The trigger keeps them equal, so any row here
 * means something wrote around it.
 */
export async function checkPaidTotals(
  db: Db,
  ctx: ActorContext,
): Promise<{ mismatched: string[] }> {
  authorize(ctx, READ);
  return { mismatched: await selectPaidMismatches(db) };
}

/** Clients a payment can be recorded for: those with an approved statement. */
export async function listBilledClientIds(db: Db, ctx: ActorContext): Promise<string[]> {
  authorize(ctx, WRITE);
  return selectBilledClientIds(db);
}

/**
 * The receivables as an XLSX workbook (`billing.export`): one row per
 * client, amounts in lei. Column titles come from the caller (its locale).
 */
export async function exportReceivablesXlsx(
  db: Db,
  ctx: ActorContext,
  input: { sheet: string; header: readonly string[]; statuses: Record<string, string> },
  deps: Deps = {},
): Promise<Uint8Array> {
  authorize(ctx, "billing.export");
  const today = todayInChisinau(clock(deps));
  const rows = await selectReceivables(db, today);
  const lei = (v: bigint) => Number(toDecimalLei(v));
  return writeWorkbook([
    {
      name: input.sheet,
      header: input.header,
      rows: rows.map((r) => {
        const status = r.overdueBani > 0n ? "overdue" : r.outstandingBani > 0n ? "open" : "credit";
        return [
          r.clientName ?? "",
          input.statuses[status] ?? status,
          lei(r.outstandingBani),
          lei(r.overdueBani),
          r.oldestOverdue ?? "",
          r.statements,
          lei(r.creditBani),
        ];
      }),
    },
  ]);
}
