import { lastActionAt, recordAudit } from "@/modules/audit";
import { sql } from "drizzle-orm";
import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import { addDays, todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";

import * as q from "../db/overview";
import { selectLatestRuns } from "../db/runs";
import { REFRESH_REQUESTED } from "./refresh";
import { type Aging, ageReceivables } from "../engine/aging";
import { addMonths, monthOf } from "../engine/calendar";
import { type Forecast, forecast } from "../engine/forecast";
import { type Problem, type ProblemKey, rankProblems } from "../engine/problems";

export type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

const READ = "reporting.overview.read";
const REFRESH = "reporting.refresh";
/** How many debtors and creditors the cards list by name. */
export const TOP_CLIENTS = 5;
/** "New" leads: created in the last 30 days (plan question 8 default). */
export const NEW_LEAD_DAYS = 30;
/** Bank categories that are not spending (moving money between own accounts). */
export const NOT_SPENDING = ["own_transfer"] as const;
/** A manual refresh within this long of the last run is not repeated. */
export const REFRESH_COOL_DOWN_MS = 60_000;

/**
 * The source permission each problem needs: the same one as the list it
 * links to, so a count is never shown to someone who can't open its list.
 */
const PROBLEM_PERMISSION: Record<ProblemKey, PermissionCode> = {
  efacturaFailed: "billing.read",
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

export interface Overview {
  today: string;
  /** Only the problems the reader may open, non-zero, most urgent first. */
  problems: Problem[];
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

/**
 * The management overview (`/overview`, ADR-060). Needs
 * `reporting.overview.read`; each card also needs its source module's read
 * permission and is `null` without it. Money and trends are as of the last
 * refresh (`getRefreshStatus`); problems are live; overdue is judged on
 * today's date in Chisinau.
 */
export async function getOverview(db: Db, ctx: ActorContext, deps: Deps = {}): Promise<Overview> {
  authorize(ctx, READ);
  const today = todayInChisinau(clock(deps));
  const month = monthOf(today);
  const has = (p: PermissionCode) => can(ctx, p);

  const problemCounts = async (): Promise<Problem[]> => {
    const items: { key: ProblemKey; n: () => Promise<number> }[] = [
      { key: "efacturaFailed", n: () => q.countEfacturaProblems(db) },
      { key: "statementsStale", n: () => q.countStaleStatements(db) },
      { key: "milestonesDue", n: () => q.countDueMilestones(db, today) },
      { key: "bankToReview", n: () => q.countBankToReview(db) },
      { key: "ordersLate", n: () => q.countLateOrders(db, today) },
      { key: "tasksOverdue", n: () => q.countOverdueTasks(db, today) },
      { key: "offersAwaitingApproval", n: () => q.countPendingOffers(db) },
    ];
    const allowed = items.filter((i) => has(PROBLEM_PERMISSION[i.key]));
    const counts = await Promise.all(allowed.map(async (i) => ({ key: i.key, n: await i.n() })));
    const servicing: Problem[] = [];
    if (has(PROBLEM_PERMISSION.idleToConfirm) || has(PROBLEM_PERMISSION.partsToApprove)) {
      const open = await q.countServicingOpenItems(db);
      if (has(PROBLEM_PERMISSION.idleToConfirm)) {
        servicing.push({ key: "idleToConfirm", n: open.idleReported });
      }
      if (has(PROBLEM_PERMISSION.partsToApprove)) {
        servicing.push({ key: "partsToApprove", n: open.partsRequested });
      }
    }
    return rankProblems([...counts, ...servicing]);
  };

  const named = async <T extends { clientId: string }>(rows: T[]): Promise<Named<T>[]> => {
    if (rows.length === 0) return [];
    const names = await q.selectClientNames(
      db,
      rows.map((r) => r.clientId),
    );
    return rows.map((r) => ({ ...r, clientName: names.get(r.clientId) ?? null }));
  };

  const debtors = async (): Promise<Overview["debtors"]> => {
    const aging = ageReceivables(await q.selectReceivables(db), today);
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
    const rows = (await q.selectDebits(db, last)).filter(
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

  const idle = async (): Promise<Overview["idle"]> => {
    const [open, byMonth] = await Promise.all([
      q.selectOpenIdle(db, today),
      q.selectIdleByMonth(db),
    ]);
    return { ...open, byMonth };
  };

  const accounting = async (): Promise<Overview["accounting"]> => {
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

  const sales = async (): Promise<Overview["sales"]> => {
    const since = addDays(today, -(NEW_LEAD_DAYS - 1));
    const [leadsBySource, pipeline] = await Promise.all([
      q.selectLeadsBySource(db, since),
      q.selectPipeline(db),
    ]);
    return { leadsSince: since, leadsBySource, pipeline };
  };

  const budget = async (): Promise<Forecast> => {
    const [fees, quarterly, receivables, milestones, debits] = await Promise.all([
      q.selectFees(db),
      q.selectQuarterly(db),
      q.selectReceivables(db),
      q.selectOpenMilestones(db),
      q.selectDebits(db, addMonths(month, -3)),
    ]);
    return forecast({
      today,
      fees,
      quarterly,
      receivables,
      milestones,
      debits,
      excludedCategories: NOT_SPENDING,
    });
  };

  const when = <T>(allowed: boolean, load: () => Promise<T>) =>
    allowed ? load() : Promise.resolve(null);
  const [
    problems,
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
    problemCounts(),
    when(has("billing.read"), debtors),
    when(has("billing.read"), credits),
    when(has("procurement.read"), () => q.selectOpenSupplierOrders(db, today)),
    when(has("bank.read"), lastMonthSpending),
    when(has("servicing.read"), idle),
    when(has("projects.read"), () => q.selectProjectStages(db)),
    when(has("billing.read"), accounting),
    when(has("sales.read"), sales),
    // Every part of the forecast is money from billing, bank and sales contracts.
    when(has("billing.read") && has("bank.read") && has("sales.contract.read"), budget),
  ]);

  return {
    today,
    problems,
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
