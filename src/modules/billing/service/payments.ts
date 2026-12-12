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

export interface AllocationPlan {
  statementId: string;
  amountBani: bigint;
}

/**
 * Pure: splits `available` over open statements, oldest due first, each up
 * to what it still owes. What is left stays on the payment as credit.
 */
export function planOldestFirst(
  available: bigint,
  open: readonly Pick<OpenStatement, "id" | "totalBani" | "paidBani">[],
): AllocationPlan[] {
  const plan: AllocationPlan[] = [];
  let left = available;
  for (const s of open) {
    if (left <= 0n) break;
    const owed = s.totalBani - s.paidBani;
    if (owed <= 0n) continue;
    const take = owed < left ? owed : left;
    plan.push({ statementId: s.id, amountBani: take });
    left -= take;
  }
  return plan;
}

/**
 * Applies `allocate` to a locked payment: checks the statements belong to
 * the payment's client, are approved and still owe at least the amount,
 * and that the payment has enough left. The payment is locked before its
 * statements (ADR-055 lock order); this function takes both locks.
 */
async function applyAllocations(
  tx: Tx,
  ctx: ActorContext,
  p: { id: string; clientId: string },
  allocate: Exclude<Allocate, "none">,
  by: string,
  at: Date,
): Promise<AllocationPlan[]> {
  const ids = allocate === "oldest" ? undefined : allocate.map((a) => a.statementId);
  const locked = await selectPayment(tx, p.id, true);
  if (!locked) throw new NotFound();
  if (locked.voidedAt) throw new Conflict("payment_voided");
  const open = await selectOpenStatements(tx, p.clientId, { ids, lock: true });
  const available = locked.amountBani - locked.allocatedBani;
  let plan: AllocationPlan[];
  if (allocate === "oldest") {
    plan = planOldestFirst(available, open);
  } else {
    const byId = new Map(open.map((s) => [s.id, s]));
    const errors: { path: string; code: string }[] = [];
    allocate.forEach((a, i) => {
      const s = byId.get(a.statementId);
      if (!s) errors.push({ path: `allocate.${i}.statementId`, code: "statement_not_open" });
      else if (a.amountBani > s.totalBani - s.paidBani) {
        errors.push({ path: `allocate.${i}.amountBani`, code: "over_outstanding" });
      }
    });
    if (errors.length > 0) throw new Conflict("allocation_refused", errors);
    plan = allocate.map((a) => ({ statementId: a.statementId, amountBani: a.amountBani }));
    const total = plan.reduce((sum, a) => sum + a.amountBani, 0n);
    if (total > available) throw new Conflict("over_allocated");
  }
  if (plan.length === 0) return plan;
  await insertAllocations(
    tx,
    plan.map((a) => ({
      id: newId(),
      paymentId: p.id,
      statementId: a.statementId,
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
    after: {
      allocations: plan.map((a) => ({
        statementId: a.statementId,
        amountBani: String(a.amountBani),
      })),
    },
  });
  return plan;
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
      return { paymentId, allocated };
    })
    .catch((error: unknown) => {
      const pg = postgresError(error);
      // An unknown client id fails the foreign key: report it as not found.
      if (pg?.code === "23503" && pg.constraint === "payment_client_fk") throw new NotFound();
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
    await lockStatements(tx, [a.statementId]);
    if ((await reverseAllocations(tx, { id: a.id }, by, at)) === 0) {
      throw new Conflict("already_reversed");
    }
    await recordAudit(tx, ctx, {
      action: "billing.payment.reverse_allocation",
      entityType: "payment",
      entityId: a.paymentId,
      before: { allocationId: a.id, statementId: a.statementId, amountBani: String(a.amountBani) },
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
  const open =
    p.clientId && !p.voidedAt
      ? await selectOpenStatements(db, p.clientId)
      : ([] as OpenStatement[]);
  return {
    payment: { ...p, creditBani: p.voidedAt ? 0n : p.amountBani - p.allocatedBani },
    allocations,
    open,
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
