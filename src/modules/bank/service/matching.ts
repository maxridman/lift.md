import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  findStatementsForMatching,
  type MatchableStatement,
  recordBankPayment,
  voidBankPayment,
} from "@/modules/billing";
import { findClientsByPayer } from "@/modules/register";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, DomainError, NotFound } from "@/platform/problem";

import {
  archiveRule,
  type BankTransactionRow,
  decideSuggestion,
  type IncomingLine,
  insertMatch,
  insertRule,
  insertSuggestions,
  lockTransaction,
  markMatchReversed,
  selectActiveMatch,
  selectAccountLabel,
  selectActiveRules,
  selectCategory,
  selectIncomingLines,
  selectMatches,
  selectTabCounts,
  selectTransaction,
  selectTransactionList,
  type TransactionListRow,
  type TransactionTab,
  selectOpenSuggestions,
  selectRuleList,
  selectSuggestion,
  selectSuggestions,
  selectUndecidedIds,
  setTransactionStatus,
  supersedeOpenSuggestions,
} from "../db/matching";
import { suggestCategory } from "../engine/expense-rules";
import { ENGINE_VERSION, matchCredit, type OpenStatement } from "../engine/match";
import { extractReferences } from "../engine/references";
import {
  archiveExpenseRuleSchema,
  assignCategorySchema,
  listIncomingSchema,
  listTransactionsSchema,
  matchManuallySchema,
  reverseMatchSchema,
  runMatchingSchema,
  suggestionDecisionSchema,
  transactionIdSchema,
} from "../schemas";

/*
 * Matching service (M3 phase 6, ADR-057). The worker runs the pure engine on
 * a committed import's new lines and writes suggestions; rule 1 (an exact,
 * quoted, unambiguous payment) is applied at once on the committer's behalf
 * when they may record payments. People confirm, reject, match by hand,
 * categorize and reverse. Lock order: the bank line, then billing's payment,
 * then statements. A line has at most one active decision (unique index),
 * and a client match has exactly one live billing payment (0032).
 */

export const BANK_TRANSACTION_MATCHED = "bank.transaction.matched.v1";
/** Queue that matches a committed import's new lines. */
export const MATCH_SUBSCRIBER = "bank.match";

const MATCH = "bank.match" as const;
const ASSIGN = "bank.expense.assign" as const;
const SETTINGS = "bank.settings.write" as const;

type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();
type Allocate = z.output<typeof matchManuallySchema>["allocate"];
type Plan = { statementId: string; amountBani: bigint }[];

const DECIDED = new Set(["matched", "categorized"]);

const toOpen = (s: MatchableStatement): OpenStatement => ({
  id: s.id,
  clientId: s.clientId,
  number: s.number,
  efacturaKey: s.efacturaKeys[0] ?? null,
  invoiceId: s.invoiceId,
  periodMonth: s.periodMonth,
  outstandingBani: s.outstandingBani,
});

/** What the engine needs for one credit: payers, quoted and open statements. */
async function creditInput(tx: Tx, ctx: ActorContext, line: BankTransactionRow) {
  const refs = extractReferences(line.purpose ?? undefined);
  const payers = await findClientsByPayer(tx, ctx, {
    ibans: line.counterpartyIban ? [line.counterpartyIban] : [],
    idnos: line.counterpartyIdno ? [line.counterpartyIdno] : [],
    contracts: refs.contracts,
  });
  const byIban = line.counterpartyIban ? (payers.byIban[line.counterpartyIban] ?? []) : [];
  const byIdno = line.counterpartyIdno ? (payers.byIdno[line.counterpartyIdno] ?? []) : [];
  const byContract = [...new Set(Object.values(payers.byContract).flat())];
  const quoted =
    refs.statements.length + refs.efactura.length === 0
      ? []
      : await findStatementsForMatching(tx, ctx, {
          numbers: refs.statements,
          efactura: refs.efactura,
        });
  const referenced = quoted.filter(
    (s) =>
      (s.number !== null && refs.statements.includes(s.number)) ||
      s.efacturaKeys.some((k) => refs.efactura.includes(k)),
  );
  const clients = [
    ...new Set([...byIban, ...byIdno, ...byContract, ...referenced.map((s) => s.clientId)]),
  ];
  const open =
    clients.length === 0 ? [] : await findStatementsForMatching(tx, ctx, { clientIds: clients });
  const openByClient: Record<string, OpenStatement[]> = {};
  for (const s of open) {
    if (s.outstandingBani <= 0n) continue;
    (openByClient[s.clientId] ??= []).push(toOpen(s));
  }
  return {
    amountBani: line.amountBani,
    purpose: line.purpose ?? "",
    payers: { byIban, byIdno, byContract },
    referenced: referenced.map(toOpen),
    openByClient,
  };
}

/** Records the client payment for a locked line and the decision that points at it. */
async function matchToClient(
  tx: Tx,
  ctx: ActorContext,
  line: BankTransactionRow,
  m: { clientId: string; allocate: Allocate; rule: string; auto: boolean },
  at: Date,
): Promise<string> {
  const by = actingUser(ctx, MATCH);
  const { paymentId, allocated, created } = await recordBankPayment(
    tx,
    ctx,
    {
      bankTransactionId: line.id,
      clientId: m.clientId,
      receivedOn: line.bookingDate,
      amountBani: line.amountBani,
      reference: line.purpose?.trim().slice(0, 300) || undefined,
      allocate: m.allocate,
    },
    { now: () => at },
  );
  // A live payment without an active match means something wrote around us.
  if (!created) throw new Conflict("already_matched");
  const matchId = newId();
  await insertMatch(tx, {
    id: matchId,
    bankTransactionId: line.id,
    kind: "client_payment",
    clientId: m.clientId,
    paymentId,
    rule: m.rule,
    auto: m.auto,
    decidedBy: by,
    decidedAt: at,
  });
  await setTransactionStatus(tx, line.id, "matched");
  await recordAudit(tx, ctx, {
    action: m.auto ? "bank.match.auto" : "bank.match.confirm",
    entityType: "bank_transaction",
    entityId: line.id,
    before: { status: line.status },
    after: {
      status: "matched",
      clientId: m.clientId,
      paymentId,
      rule: m.rule,
      allocations: allocated.map((a) => ({ ...a, amountBani: String(a.amountBani) })),
    },
  });
  await emit(tx, ctx, {
    type: BANK_TRANSACTION_MATCHED,
    aggregateType: "bank_transaction",
    aggregateId: line.id,
    payload: { transactionId: line.id, kind: "client_payment", clientId: m.clientId, paymentId },
  });
  return matchId;
}

async function categorize(
  tx: Tx,
  ctx: ActorContext,
  line: BankTransactionRow,
  m: { categoryId: string; rule: string },
  at: Date,
): Promise<string> {
  const by = actingUser(ctx, ASSIGN);
  const category = await selectCategory(tx, m.categoryId);
  if (!category) throw new NotFound();
  if (category.archivedAt) throw new Conflict("category_archived");
  if (category.appliesTo !== "both" && category.appliesTo !== line.direction) {
    throw new Conflict("category_not_applicable");
  }
  const matchId = newId();
  await insertMatch(tx, {
    id: matchId,
    bankTransactionId: line.id,
    kind: "category",
    expenseCategoryId: category.id,
    rule: m.rule,
    decidedBy: by,
    decidedAt: at,
  });
  await setTransactionStatus(tx, line.id, "categorized");
  await recordAudit(tx, ctx, {
    action: "bank.match.categorize",
    entityType: "bank_transaction",
    entityId: line.id,
    before: { status: line.status },
    after: { status: "categorized", categoryId: category.id, rule: m.rule },
  });
  await emit(tx, ctx, {
    type: BANK_TRANSACTION_MATCHED,
    aggregateType: "bank_transaction",
    aggregateId: line.id,
    payload: { transactionId: line.id, kind: "category", categoryId: category.id },
  });
  return matchId;
}

/** Locks the line and refuses it when it is unknown or already decided. */
async function lockUndecided(tx: Tx, id: string): Promise<BankTransactionRow> {
  const line = await lockTransaction(tx, id);
  if (!line) throw new NotFound();
  if (DECIDED.has(line.status) || (await selectActiveMatch(tx, id))) {
    throw new Conflict("already_matched");
  }
  return line;
}

export type MatchOutcome = "auto" | "suggested" | "unmatched" | "skipped";

type SuggestionDraft = { rule: string; clientId?: string; plan?: Plan; categoryId?: string };

const draftKey = (d: {
  rule: string;
  clientId?: string | null;
  categoryId?: string | null;
  expenseCategoryId?: string | null;
}) => `${d.rule}|${d.clientId ?? ""}|${d.categoryId ?? d.expenseCategoryId ?? ""}`;

const samePlan = (stored: unknown, plan: Plan | undefined) =>
  JSON.stringify(stored ?? []) ===
  JSON.stringify(
    (plan ?? []).map((a) => ({ statementId: a.statementId, amountBani: String(a.amountBani) })),
  );

/**
 * Runs the engine on one line in its own transaction. Undecided lines only;
 * their open suggestions are replaced. `auto` is the committer's actor:
 * rule 1 is applied for them when they hold `bank.match` and
 * `billing.payment.write`, otherwise (or if billing refuses the plan, say a
 * statement was paid meanwhile) it stays a suggestion.
 */
async function matchLine(
  db: Db,
  ctx: ActorContext,
  id: string,
  rules: Awaited<ReturnType<typeof selectActiveRules>>,
  auto: ActorContext | null,
  at: Date,
): Promise<MatchOutcome> {
  return db.transaction(async (tx) => {
    const line = await lockTransaction(tx, id);
    if (!line || DECIDED.has(line.status)) return "skipped";
    const drafts: SuggestionDraft[] = [];
    if (line.direction === "debit") {
      const hit = suggestCategory(
        {
          counterpartyIban: line.counterpartyIban ?? undefined,
          counterpartyIdno: line.counterpartyIdno ?? undefined,
          purpose: line.purpose ?? undefined,
        },
        rules,
      );
      if (hit) drafts.push({ rule: "E1", categoryId: hit.categoryId });
    } else {
      const result = matchCredit(await creditInput(tx, ctx, line));
      if (result.kind === "auto") {
        if (auto && can(auto, MATCH) && can(auto, "billing.payment.write")) {
          try {
            await matchToClient(
              tx,
              auto,
              line,
              { clientId: result.clientId, allocate: result.plan, rule: "R1", auto: true },
              at,
            );
            return "auto";
          } catch (error) {
            // Billing refused (rolled back to its savepoint): a person decides.
            if (!(error instanceof DomainError)) throw error;
          }
        }
        drafts.push({ rule: "R1", clientId: result.clientId, plan: result.plan });
      } else if (result.kind === "suggest") {
        for (const s of result.suggestions) {
          drafts.push({ rule: s.rule, clientId: s.clientId, plan: s.plan });
        }
      }
    }
    // What a person turned down is not proposed again; unchanged proposals stay as they are.
    const earlier = await selectSuggestions(tx, id);
    const rejected = new Set(earlier.filter((e) => e.status === "rejected").map(draftKey));
    const fresh = drafts.filter((d) => !rejected.has(draftKey(d)));
    const open = earlier.filter((e) => e.status === "open").sort((a, b) => a.rank - b.rank);
    if (
      open.length === fresh.length &&
      open.every((o, i) => draftKey(o) === draftKey(fresh[i]!) && samePlan(o.plan, fresh[i]!.plan))
    ) {
      return fresh.length > 0 ? "suggested" : "unmatched";
    }
    drafts.splice(0, drafts.length, ...fresh);
    await supersedeOpenSuggestions(tx, id);
    await insertSuggestions(
      tx,
      drafts.map((d, i) => ({
        id: newId(),
        bankTransactionId: id,
        rank: i + 1,
        rule: d.rule,
        clientId: d.clientId ?? null,
        expenseCategoryId: d.categoryId ?? null,
        plan: (d.plan ?? []).map((a) => ({
          statementId: a.statementId,
          amountBani: String(a.amountBani),
        })),
        engineVersion: ENGINE_VERSION,
        createdAt: at,
      })),
    );
    const status = drafts.length > 0 ? "suggested" : "unmatched";
    if (status !== line.status || drafts.length > 0) {
      await setTransactionStatus(tx, id, status);
      await recordAudit(tx, ctx, {
        action: "bank.match.suggest",
        entityType: "bank_transaction",
        entityId: id,
        before: { status: line.status },
        after: { status, suggestions: drafts.map((d) => d.rule) },
      });
    }
    return status;
  });
}

/**
 * The `bank.match` job: matches an import's undecided lines, one
 * transaction per line, so a failure on one keeps the others.
 */
export async function runMatching(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof runMatchingSchema>,
  deps: Deps & { auto?: ActorContext | null } = {},
): Promise<Record<MatchOutcome, number>> {
  authorize(ctx, MATCH);
  const { importId } = runMatchingSchema.parse(input);
  const at = clock(deps);
  const rules = await selectActiveRules(db);
  const counts: Record<MatchOutcome, number> = { auto: 0, suggested: 0, unmatched: 0, skipped: 0 };
  for (const id of await selectUndecidedIds(db, importId)) {
    counts[await matchLine(db, ctx, id, rules, deps.auto ?? null, at)] += 1;
  }
  return counts;
}

/** Accepts a suggestion: a client payment as planned, or the category. */
export async function confirmSuggestion(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof suggestionDecisionSchema>,
  deps: Deps = {},
): Promise<{ matchId: string }> {
  authorize(ctx, MATCH);
  const { suggestionId } = suggestionDecisionSchema.parse(input);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const found = await selectSuggestion(tx, suggestionId);
    if (!found) throw new NotFound();
    const line = await lockUndecided(tx, found.bankTransactionId);
    // Read again under the line's lock: a rerun may have superseded it.
    const s = await selectSuggestion(tx, suggestionId);
    if (!s || s.status !== "open") throw new Conflict("suggestion_closed");
    let matchId: string;
    if (s.clientId) {
      const plan: Plan = (s.plan as { statementId: string; amountBani: string }[]).map((a) => ({
        statementId: a.statementId,
        amountBani: BigInt(a.amountBani),
      }));
      matchId = await matchToClient(
        tx,
        ctx,
        line,
        {
          clientId: s.clientId,
          allocate: plan.length > 0 ? plan : "none",
          rule: s.rule,
          auto: false,
        },
        at,
      );
    } else {
      authorize(ctx, ASSIGN);
      matchId = await categorize(
        tx,
        ctx,
        line,
        { categoryId: s.expenseCategoryId!, rule: s.rule },
        at,
      );
    }
    await decideSuggestion(tx, s.id, "accepted", actingUser(ctx, MATCH), at);
    await supersedeOpenSuggestions(tx, line.id);
    return { matchId };
  });
}

/** Turns a suggestion down; a line with none left goes back to unmatched. */
export async function rejectSuggestion(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof suggestionDecisionSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MATCH);
  const { suggestionId } = suggestionDecisionSchema.parse(input);
  const by = actingUser(ctx, MATCH);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const found = await selectSuggestion(tx, suggestionId);
    if (!found) throw new NotFound();
    if (found.expenseCategoryId) authorize(ctx, ASSIGN);
    const line = await lockTransaction(tx, found.bankTransactionId);
    if (!line) throw new NotFound();
    if (!(await decideSuggestion(tx, suggestionId, "rejected", by, at))) {
      throw new Conflict("suggestion_closed");
    }
    const left = await selectOpenSuggestions(tx, line.id);
    if (left.length === 0 && line.status === "suggested") {
      await setTransactionStatus(tx, line.id, "unmatched");
    }
    await recordAudit(tx, ctx, {
      action: "bank.match.reject",
      entityType: "bank_transaction",
      entityId: line.id,
      before: { status: line.status },
      after: { suggestionId, rule: found.rule, openLeft: left.length },
    });
  });
}

/** Matches a credit to a client by hand: oldest first, nothing yet, or listed statements. */
export async function matchManually(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof matchManuallySchema>,
  deps: Deps = {},
): Promise<{ matchId: string }> {
  authorize(ctx, MATCH);
  const data = matchManuallySchema.parse(input);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const line = await lockUndecided(tx, data.transactionId);
    if (line.direction !== "credit") throw new Conflict("not_a_credit");
    await supersedeOpenSuggestions(tx, line.id);
    const matchId = await matchToClient(
      tx,
      ctx,
      line,
      { clientId: data.clientId, allocate: data.allocate, rule: "manual", auto: false },
      at,
    );
    return { matchId };
  });
}

/** Gives a line a category; `remember` also adds a rule for the counterparty. */
export async function assignCategory(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof assignCategorySchema>,
  deps: Deps = {},
): Promise<{ matchId: string; ruleId: string | null }> {
  authorize(ctx, ASSIGN);
  const data = assignCategorySchema.parse(input);
  if (data.remember) authorize(ctx, SETTINGS);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const line = await lockUndecided(tx, data.transactionId);
    await supersedeOpenSuggestions(tx, line.id);
    const matchId = await categorize(
      tx,
      ctx,
      line,
      { categoryId: data.categoryId, rule: "manual" },
      at,
    );
    let ruleId: string | null = null;
    if (data.remember) {
      const iban = line.counterpartyIban;
      const idno = iban ? null : line.counterpartyIdno;
      if (!iban && !idno) throw new Conflict("nothing_to_remember");
      ruleId = newId();
      await insertRule(tx, {
        id: ruleId,
        categoryId: data.categoryId,
        counterpartyIban: iban,
        counterpartyIdno: idno,
        createdBy: actingUser(ctx, SETTINGS),
        createdAt: at,
      });
      await recordAudit(tx, ctx, {
        action: "bank.rule.create",
        entityType: "expense_rule",
        entityId: ruleId,
        after: { categoryId: data.categoryId, counterpartyIban: iban, counterpartyIdno: idno },
      });
    }
    return { matchId, ruleId };
  });
}

/**
 * Takes a decision back with a reason. A client match voids its billing
 * payment (its allocations return to the statements); the line is open again.
 */
export async function reverseMatch(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof reverseMatchSchema>,
  deps: Deps = {},
): Promise<void> {
  // Either decision permission to start; the match's own kind is checked below.
  if (!can(ctx, ASSIGN)) authorize(ctx, MATCH);
  const data = reverseMatchSchema.parse(input);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const line = await lockTransaction(tx, data.transactionId);
    if (!line) throw new NotFound();
    const m = await selectActiveMatch(tx, line.id);
    if (!m) throw new Conflict("not_matched");
    authorize(ctx, m.kind === "client_payment" ? MATCH : ASSIGN);
    const by = actingUser(ctx);
    if (m.kind === "client_payment") {
      await voidBankPayment(
        tx,
        ctx,
        { bankTransactionId: line.id, reason: data.reason },
        { now: () => at },
      );
    }
    await markMatchReversed(tx, m.id, by, at, data.reason);
    await setTransactionStatus(tx, line.id, "unmatched");
    await recordAudit(tx, ctx, {
      action: "bank.match.reverse",
      entityType: "bank_transaction",
      entityId: line.id,
      before: {
        status: line.status,
        kind: m.kind,
        paymentId: m.paymentId,
        categoryId: m.expenseCategoryId,
      },
      after: { status: "unmatched" },
      reason: data.reason,
    });
  });
}

const LIST_LIMIT = 200;

/** A review queue tab (newest first, at most 200 lines) and the size of every tab. */
export async function listBankTransactions(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listTransactionsSchema> = {},
): Promise<{
  tab: TransactionTab;
  rows: TransactionListRow[];
  counts: Record<TransactionTab, number>;
}> {
  authorize(ctx, "bank.read");
  const { tab, category, month } = listTransactionsSchema.parse(input);
  const [rows, counts] = [
    await selectTransactionList(db, tab, LIST_LIMIT, { categoryCode: category, month }),
    await selectTabCounts(db),
  ];
  return { tab, rows, counts };
}

const INCOMING_LIMIT = 5000;

/** Clients' money that came in, in any state, of one month or all, to look a payer up by name (bank.read). */
export async function listIncomingLines(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listIncomingSchema> = {},
): Promise<{ rows: IncomingLine[]; truncated: boolean }> {
  authorize(ctx, "bank.read");
  const { month } = listIncomingSchema.parse(input);
  const rows = await selectIncomingLines(db, INCOMING_LIMIT + 1, month ?? null);
  return { rows: rows.slice(0, INCOMING_LIMIT), truncated: rows.length > INCOMING_LIMIT };
}

export interface SuggestionView {
  id: string;
  rank: number;
  rule: string;
  clientId: string | null;
  categoryId: string | null;
  plan: { statementId: string; amountBani: bigint }[];
}

/** One bank line with its open suggestions and every decision it had. */
export async function getBankTransaction(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof transactionIdSchema>,
) {
  authorize(ctx, "bank.read");
  const { id } = transactionIdSchema.parse(input);
  const line = await selectTransaction(db, id);
  if (!line) throw new NotFound();
  const account = await selectAccountLabel(db, line.bankAccountId);
  const suggestions: SuggestionView[] = (await selectOpenSuggestions(db, id)).map((s) => ({
    id: s.id,
    rank: s.rank,
    rule: s.rule,
    clientId: s.clientId,
    categoryId: s.expenseCategoryId,
    plan: (s.plan as { statementId: string; amountBani: string }[]).map((a) => ({
      statementId: a.statementId,
      amountBani: BigInt(a.amountBani),
    })),
  }));
  const matches = (await selectMatches(db, id)).map((m) => ({
    id: m.id,
    kind: m.kind,
    clientId: m.clientId,
    paymentId: m.paymentId,
    categoryId: m.expenseCategoryId,
    rule: m.rule,
    auto: m.auto,
    decidedAt: m.decidedAt,
    reversedAt: m.reversedAt,
    reverseReason: m.reverseReason,
  }));
  // The raw bank row and the dedup hash stay on the server.
  const facts: Omit<typeof line, "raw" | "dedupHash"> & { raw?: unknown; dedupHash?: unknown } = {
    ...line,
  };
  delete facts.raw;
  delete facts.dedupHash;
  return { line: facts, account: account ?? null, suggestions, matches };
}

/** Remembered category rules in force (bank.read), newest first. */
export async function listExpenseRules(db: Db, ctx: ActorContext) {
  authorize(ctx, "bank.read");
  return selectRuleList(db);
}

/** Stops a rule suggesting its category; rules are archived, never changed. */
export async function archiveExpenseRule(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof archiveExpenseRuleSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, SETTINGS);
  const { id } = archiveExpenseRuleSchema.parse(input);
  const by = actingUser(ctx, SETTINGS);
  const at = clock(deps);
  await db.transaction(async (tx) => {
    const outcome = await archiveRule(tx, id, by, at);
    if (outcome === "missing") throw new NotFound();
    if (outcome === "already") throw new Conflict("already_archived");
    await recordAudit(tx, ctx, {
      action: "bank.rule.archive",
      entityType: "expense_rule",
      entityId: id,
      before: { archived: false },
      after: { archived: true },
    });
  });
}
