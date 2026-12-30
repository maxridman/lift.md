import { lastActionAt, recordAudit } from "@/modules/audit";
import { sql } from "drizzle-orm";
import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import { addDays, todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";

import * as q from "../db/overview";
import { selectLatestRuns } from "../db/runs";
import { REFRESH_REQUESTED, type RefreshStatus, refreshStatusOf } from "./refresh";
import { type Aging, ageReceivables } from "../engine/aging";
import { addMonths, monthOf } from "../engine/calendar";
import { type Forecast, forecast } from "../engine/forecast";
import { type Problem, type ProblemKey, problemsOf, rankProblems } from "../engine/problems";

export type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "reporting.overview.read";
const REFRESH = "reporting.refresh";
/** How many debtors and creditors the cards list by name. */
export const TOP_CLIENTS = 5;
/** "New" leads: created in the last 30 days (plan question 8 default). */
export const NEW_LEAD_DAYS = 30;
/** A stop longer than this many days needs attention on its own (ADR-117). */
export const LONG_STOP_DAYS = 7;
/** Bank categories that are not spending (moving money between own accounts). */
export const NOT_SPENDING = ["own_transfer"] as const;
/** A manual refresh within this long of the last run is not repeated. */
export const REFRESH_COOL_DOWN_MS = 60_000;

/** Counted by the billing module itself (`countActEdits`); the page adds them. */
type ActEditKey = "actEditsReturned" | "actEditsWaiting";

/**
 * The source permission each problem needs: the same one as the list it
 * links to, so a count is never shown to someone who can't open its list.
 */
const PROBLEM_PERMISSION: Record<Exclude<ProblemKey, ActEditKey>, PermissionCode> = {
  efacturaFailed: "billing.read",
  stopsLong: "servicing.read",
  statementsStale: "billing.read",
  milestonesDue: "sales.contract.read",
  bankToReview: "bank.read",
  idleToConfirm: "servicing.read",
  partsToApprove: "servicing.parts.approve",
  ordersLate: "procurement.read",
  tasksOverdue: "projects.read",
  offersAwaitingApproval: "sales.offer.approve",
};

type Named<T> = T & { clientName: string | null };

export interface StartFigures {
  today: string;
  /** When money and trends were computed, and a failed run after that. */
  refresh: RefreshStatus;
  /** Every open item the reader may open, zeros too (the main figures show them). */
  counts: Partial<Record<ProblemKey, number>>;
  /** The same items, non-zero only, most urgent first. */
  problems: Problem[];
  /** Incoming money on the bank payments still to review; null without `bank.read`. */
  bankToReviewBani: bigint | null;
  debtors: (Omit<Aging, "clients"> & { clients: Named<Aging["clients"][number]>[] }) | null;
  creditors: {
    credits: {
      totalBani: bigint;
      clients: Named<{ clientId: string; creditBani: bigint }>[];
    } | null;
    supplierOrders: Awaited<ReturnType<typeof q.selectOpenSupplierOrders>> | null;
    /** Last complete month's outgoing payments by category (own transfers left out). */
    lastMonthSpending: {
      month: string;
      byCategory: { categoryKey: string; amountBani: bigint }[];
    } | null;
  };
  idle:
    | (Awaited<ReturnType<typeof q.selectOpenIdle>> & {
        /** Stopped on the same weekday a week ago, for the change. */
        weekAgo: number;
        byMonth: Awaited<ReturnType<typeof q.selectIdleByMonth>>;
      })
    | null;
  projects: Awaited<ReturnType<typeof q.selectProjectStages>> | null;
  accounting: {
    lastClosedMonth: string | null;
    currentMonth: string;
    currentMonthStatus: string | null;
    months: q.BillingMonthRow[];
    nextVatChange: Awaited<ReturnType<typeof q.selectNextVatChange>>;
  } | null;
  sales: {
    leadsSince: string;
    leadsBySource: Awaited<ReturnType<typeof q.selectLeadsBySource>>;
    pipeline: Awaited<ReturnType<typeof q.selectPipeline>>;
  } | null;
  forecast: Forecast | null;
}

const once = <T>(load: () => Promise<T>) => {
  let loaded: Promise<T> | undefined;
  return () => (loaded ??= load());
};

/**
 * What the start page shows (ADR-060, ADR-117). Every signed-in person may
 * ask (`identity.self.manage`); each card needs its source module's read
 * permission and is `null` without it, so nobody sees a figure whose list they
 * can't open. The forecast and what the company owes stay with management
 * (`reporting.overview.read`). Money and trends are as of the last refresh;
 * open items are live; overdue is judged on today's date in Chisinau.
 */
export async function getStartFigures(
  db: Db,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<StartFigures> {
  authorize(ctx, "identity.self.manage");
  const today = todayInChisinau(clock(deps));
  const month = monthOf(today);
  const has = (p: PermissionCode) => can(ctx, p);
  const management = has(READ);

  const openCounts = async (): Promise<StartFigures["counts"]> => {
    const items: { key: keyof typeof PROBLEM_PERMISSION; n: () => Promise<number> }[] = [
      { key: "efacturaFailed", n: () => q.countEfacturaProblems(db) },
      { key: "statementsStale", n: () => q.countStaleStatements(db) },
      { key: "milestonesDue", n: () => q.countDueMilestones(db, today) },
      { key: "ordersLate", n: () => q.countLateOrders(db, today) },
      { key: "tasksOverdue", n: () => q.countOverdueTasks(db, today) },
      { key: "offersAwaitingApproval", n: () => q.countPendingOffers(db) },
    ];
    const allowed = items.filter((i) => has(PROBLEM_PERMISSION[i.key]));
    const counted = await Promise.all(allowed.map(async (i) => [i.key, await i.n()] as const));
    const confirms = has(PROBLEM_PERMISSION.idleToConfirm);
    const approves = has(PROBLEM_PERMISSION.partsToApprove);
    const open = confirms || approves ? await q.countServicingOpenItems(db) : null;
    return {
      ...Object.fromEntries(counted),
      ...(open && confirms ? { idleToConfirm: open.idleReported } : {}),
      ...(open && approves ? { partsToApprove: open.partsRequested } : {}),
    };
  };

  const named = async <T extends { clientId: string }>(rows: T[]): Promise<Named<T>[]> => {
    if (rows.length === 0) return [];
    const names = await q.selectClientNames(
      db,
      rows.map((r) => r.clientId),
    );
    return rows.map((r) => ({ ...r, clientName: names.get(r.clientId) ?? null }));
  };

  // Two cards read each of these: one query serves both.
  const receivables = once(() => q.selectReceivables(db));
  const debits = once(() => q.selectDebits(db, addMonths(month, -3)));

  const debtors = async (): Promise<StartFigures["debtors"]> => {
    const aging = ageReceivables(await receivables(), today);
    return { ...aging, clients: await named(aging.clients.slice(0, TOP_CLIENTS)) };
  };

  const credits = async () => {
    const rows = await q.selectClientCredits(db);
    return {
      totalBani: rows.reduce((s, r) => s + r.creditBani, 0n),
      clients: await named(rows.slice(0, TOP_CLIENTS)),
    };
  };

  const lastMonthSpending = async () => {
    const last = addMonths(month, -1);
    const rows = (await debits()).filter(
      (r) => r.month === last && !(NOT_SPENDING as readonly string[]).includes(r.categoryKey),
    );
    return {
      month: last,
      byCategory: rows
        .map(({ categoryKey, amountBani }) => ({ categoryKey, amountBani }))
        .sort((a, b) =>
          a.amountBani === b.amountBani
            ? a.categoryKey.localeCompare(b.categoryKey)
            : a.amountBani > b.amountBani
              ? -1
              : 1,
        ),
    };
  };

  const idle = async (): Promise<StartFigures["idle"]> => {
    const [open, weekAgo, byMonth] = await Promise.all([
      q.selectOpenIdle(db, today, LONG_STOP_DAYS),
      q.countIdleOn(db, addDays(today, -7)),
      q.selectIdleByMonth(db),
    ]);
    return { ...open, weekAgo, byMonth };
  };

  const accounting = async (): Promise<StartFigures["accounting"]> => {
    const [periods, months, nextVatChange] = await Promise.all([
      q.selectPeriods(db, month),
      q.selectBillingMonths(db),
      q.selectNextVatChange(db, today),
    ]);
    return {
      lastClosedMonth: periods.lastClosed,
      currentMonth: month,
      currentMonthStatus: periods.currentStatus,
      months: months.slice(-12),
      nextVatChange,
    };
  };

  const sales = async (): Promise<StartFigures["sales"]> => {
    const since = addDays(today, -(NEW_LEAD_DAYS - 1));
    const [leadsBySource, pipeline] = await Promise.all([
      q.selectLeadsBySource(db, since),
      q.selectPipeline(db),
    ]);
    return { leadsSince: since, leadsBySource, pipeline };
  };

  const budget = async (): Promise<Forecast> => {
    const [fees, quarterly, owed, milestones, spent] = await Promise.all([
      q.selectFees(db),
      q.selectQuarterly(db),
      receivables(),
      q.selectOpenMilestones(db),
      debits(),
    ]);
    return forecast({
      today,
      fees,
      quarterly,
      receivables: owed,
      milestones,
      debits: spent,
      excludedCategories: NOT_SPENDING,
    });
  };

  const when = <T>(allowed: boolean, load: () => Promise<T>) =>
    allowed ? load() : Promise.resolve(null);
  const [
    runs,
    openItems,
    bank,
    debtorsCard,
    creditsPart,
    ordersPart,
    spendingPart,
    idleCard,
    projects,
    books,
    salesCard,
    budgetCard,
  ] = await Promise.all([
    selectLatestRuns(db),
    openCounts(),
    when(has(PROBLEM_PERMISSION.bankToReview), () => q.selectBankToReview(db)),
    when(has("billing.read"), debtors),
    when(management && has("billing.read"), credits),
    when(management && has("procurement.read"), () => q.selectOpenSupplierOrders(db, today)),
    when(management && has("bank.read"), lastMonthSpending),
    when(has("servicing.read"), idle),
    when(has("projects.read"), () => q.selectProjectStages(db)),
    when(has("billing.read"), accounting),
    when(has("sales.read"), sales),
    // Every part of the forecast is money from billing, bank and sales contracts.
    when(
      management && has("billing.read") && has("bank.read") && has("sales.contract.read"),
      budget,
    ),
  ]);
  const counts: StartFigures["counts"] = {
    ...openItems,
    ...(bank ? { bankToReview: bank.n } : {}),
    ...(idleCard ? { stopsLong: idleCard.long } : {}),
  };

  return {
    today,
    refresh: refreshStatusOf(runs),
    counts,
    problems: rankProblems(problemsOf(counts)),
    bankToReviewBani: bank?.incomingBani ?? null,
    debtors: debtorsCard,
    creditors: {
      credits: creditsPart,
      supplierOrders: ordersPart,
      lastMonthSpending: spendingPart,
    },
    idle: idleCard,
    projects,
    accounting: books,
    sales: salesCard,
    forecast: budgetCard,
  };
}

const REQUEST_ENTRY = {
  action: "reporting.refresh.request",
  entityType: "reporting",
  entityId: "overview",
} as const;

export type RefreshRequest = { status: "queued" } | { status: "recent"; retryAfterSeconds: number };

/**
 * "Refresh now" (`reporting.refresh`): audited, and handed to the worker
 * through the outbox (`reporting.refresh_requested.v1`). Within a minute of
 * the last run nothing is queued; the job's queue also collapses bursts.
 */
export async function requestRefresh(
  db: Db,
  ctx: ActorContext,
  deps: Deps = {},
): Promise<RefreshRequest> {
  authorize(ctx, REFRESH);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    // One request at a time, so two quick clicks can't both pass the check.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('reporting.refresh_request'))`);
    const [{ last }, requested] = [
      await selectLatestRuns(tx),
      await lastActionAt(tx, REQUEST_ENTRY),
    ];
    // Within a minute of the last run or the last request (queued or not yet
    // run: a worker that is down must not pile up requests), nothing is queued.
    const latest = Math.max(last?.startedAt.getTime() ?? 0, requested?.getTime() ?? 0);
    const since = at.getTime() - latest;
    if (since < REFRESH_COOL_DOWN_MS) {
      return {
        status: "recent",
        retryAfterSeconds: Math.ceil((REFRESH_COOL_DOWN_MS - since) / 1000),
      };
    }
    await recordAudit(tx, ctx, {
      ...REQUEST_ENTRY,
      before: null,
      after: { requestedAt: at.toISOString() },
    });
    await emit(tx, ctx, {
      type: REFRESH_REQUESTED,
      aggregateType: "reporting",
      aggregateId: "overview",
      payload: { trigger: "manual" },
    });
    return { status: "queued" };
  });
}
