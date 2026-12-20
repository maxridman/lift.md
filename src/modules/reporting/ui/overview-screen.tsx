"use client";

import {
  AlertTriangle,
  CalendarClock,
  HandCoins,
  PauseCircle,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { formatMonth, type UiLocale } from "@/platform/dates";
import {
  Alert,
  BarChart,
  Button,
  Card,
  DateText,
  EmptyState,
  KpiCard,
  MoneyText,
  PageHeader,
  StatusBadge,
  useActionRunner,
  useRefreshWhile,
} from "@/ui";

import { AGING_BUCKETS, RECEIVABLE_DEPARTMENTS } from "../engine/aging";
import type { ProblemKey } from "../engine/problems";
import type { Overview } from "../service/overview";

/*
 * The management overview (M7 phase 7, ADR-060): open problems first, then
 * money, stopped elevators, projects and sales. Each figure links to the list
 * it came from, already filtered; cards the reader may not see are absent
 * (the service returns null for them). Money and trends are "as of" the last
 * refresh; problems are live.
 */

/** Data older than this (a missed nightly run) gets a warning. */
export const STALE_AFTER_MS = 26 * 60 * 60 * 1000;

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface OverviewScreenProps {
  overview: Overview;
  asOf: string | null;
  lastFailedAt: string | null;
  /** Server time when the page was built (ISO), for the stale warning. */
  now: string;
  /** Bank category names by code. */
  categoryNames: Record<string, string>;
  canRefresh: boolean;
  refresh: Action;
  /** The "What's new" card (News, ADR-100), built by the page. */
  news?: ReactNode;
}

const PROBLEM_HREF: Record<ProblemKey, (month: string) => string> = {
  efacturaFailed: () => "/billing/periods",
  statementsStale: (month) => `/billing/periods/${month}?f.show=flagged`,
  milestonesDue: () => "/billing/milestones?tab=due",
  bankToReview: () => "/bank/transactions?tab=review",
  idleToConfirm: () => "/servicing/idle-periods",
  partsToApprove: () => "/servicing/parts",
  ordersLate: () => "/procurement/requests?tab=ordered&late=1",
  tasksOverdue: () => "/projects?f.overdue=1",
  offersAwaitingApproval: () => "/sales/approvals",
};

const toNumber = (bani: bigint) => Number(bani);

type ForecastMonth = NonNullable<Overview["forecast"]>["months"][number];
/** Forecast rows top to bottom; spending shows as negative. */
const FORECAST_ROWS: readonly (readonly [
  "fees" | "receivables" | "milestones" | "outflow" | "net",
  (m: ForecastMonth) => bigint,
])[] = [
  ["fees", (m) => m.feesBani],
  ["receivables", (m) => m.receivablesBani],
  ["milestones", (m) => m.milestonesBani],
  ["outflow", (m) => -m.outflowBani],
  ["net", (m) => m.netBani],
];

export function OverviewScreen({
  overview,
  asOf,
  lastFailedAt,
  now,
  categoryNames,
  canRefresh,
  refresh,
  news = null,
}: OverviewScreenProps) {
  const t = useTranslations("overview");
  const tp = useTranslations("projects");
  const ts = useTranslations("sales");
  const locale = useLocale() as UiLocale;
  const run = useActionRunner();
  const [request, setRequest] = useState<{ asOf: string | null; at: string } | null>(null);
  // After "Refresh now", reload the page until a newer "as of" arrives, or
  // the run fails (its failure then shows as the stale warning).
  const waiting =
    request !== null &&
    request.asOf === asOf &&
    !(lastFailedAt !== null && lastFailedAt > request.at);
  const slow = useRefreshWhile(waiting);

  const month = (m: string) => formatMonth(m.slice(0, 7), locale);
  const o = overview;
  const currentMonth = o.today.slice(0, 7);
  const stale =
    asOf === null ||
    new Date(now).getTime() - new Date(asOf).getTime() > STALE_AFTER_MS ||
    (lastFailedAt !== null && lastFailedAt > asOf);
  const category = (key: string) =>
    key.startsWith("~")
      ? t(`categories.${key.slice(1)}` as "categories.none")
      : (categoryNames[key] ?? key);

  const onRefresh = async () => {
    try {
      // A refresh within the last minute comes back as a rate_limited problem.
      await run(() => refresh({}), t("refreshQueued"));
      setRequest({ asOf, at: new Date().toISOString() });
    } catch {
      // The runner already showed the problem.
    }
  };

  const debtors = o.debtors;
  const credits = o.creditors.credits;
  const nothingVisible =
    o.problems.length === 0 &&
    !debtors &&
    !credits &&
    !o.idle &&
    !o.projects &&
    !o.accounting &&
    !o.sales &&
    !o.forecast &&
    !o.creditors.supplierOrders &&
    !o.creditors.lastMonthSpending;

  return (
    <>
      <PageHeader
        title={t("title")}
        description={
          asOf ? (
            <>
              {t("asOf")} <DateText value={asOf} format="datetime" />
            </>
          ) : (
            t("neverRefreshed")
          )
        }
        actions={
          canRefresh ? (
            <Button
              variant="secondary"
              iconLeft={<RefreshCw />}
              loading={waiting && !slow}
              onClick={() => void onRefresh()}
            >
              {t("refresh")}
            </Button>
          ) : null
        }
      />

      {stale ? (
        <Alert tone="warning" title={t("staleTitle")}>
          {lastFailedAt && (!asOf || lastFailedAt > asOf) ? t("staleFailed") : t("staleBody")}
        </Alert>
      ) : null}
      {slow ? <Alert tone="info" title={t("refreshSlow")} /> : null}
      {news}

      <Card title={t("problems.title")} description={t("problems.hint")}>
        {o.problems.length === 0 ? (
          <EmptyState title={t("problems.none")} />
        ) : (
          <ul className="flex flex-col divide-y divide-border" aria-label={t("problems.title")}>
            {o.problems.map((p) => (
              <li key={p.key}>
                <Link
                  href={PROBLEM_HREF[p.key](currentMonth)}
                  className="flex items-center justify-between gap-3 py-2.5 text-body hover:text-primary"
                >
                  <span className="flex items-center gap-2">
                    <AlertTriangle aria-hidden="true" className="size-4 text-warning" />
                    {t(`problems.${p.key}`, { n: p.n })}
                  </span>
                  <span aria-hidden="true" className="font-medium numeric">
                    {p.n}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {debtors ? (
          <KpiCard
            label={t("kpi.overdue")}
            value={<MoneyText bani={debtors.overdueBani} toneNegative={false} />}
            icon={<AlertTriangle />}
            hint={t("kpi.overdueHint", { n: debtors.overdueClients })}
            href="/billing/receivables?f.status=overdue"
            linkAs={Link}
          />
        ) : null}
        {credits ? (
          <KpiCard
            label={t("kpi.credits")}
            value={<MoneyText bani={credits.totalBani} />}
            icon={<HandCoins />}
            hint={t("kpi.creditsHint")}
            href="/billing/receivables?f.status=credit"
            linkAs={Link}
          />
        ) : null}
        {o.idle ? (
          <KpiCard
            label={t("kpi.stopped")}
            value={o.idle.open}
            icon={<PauseCircle />}
            hint={t("kpi.stoppedHint", { fee: o.idle.affectingFee, days: o.idle.daysStopped })}
            href="/servicing/idle-periods#stopped-now"
            linkAs={Link}
          />
        ) : null}
        {o.sales ? (
          <KpiCard
            label={t("kpi.leads")}
            value={o.sales.leadsBySource.reduce((n, r) => n + r.n, 0)}
            icon={<Sparkles />}
            hint={t("kpi.leadsHint")}
            href={`/sales?view=list&f.created=${o.sales.leadsSince}..`}
            linkAs={Link}
          />
        ) : null}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {debtors ? (
          <Card title={t("debtors.title")} description={t("debtors.hint")}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-5">
              {AGING_BUCKETS.map((b) => (
                <div key={b} className="flex flex-col gap-0.5">
                  <dt className="text-label text-text-muted">{t(`aging.${b}`)}</dt>
                  <dd className="font-medium">
                    <MoneyText bani={debtors.buckets[b]} />
                  </dd>
                </div>
              ))}
            </dl>
            <table className="mt-4 w-full text-body">
              <caption className="sr-only">{t("debtors.byDepartment")}</caption>
              <thead>
                <tr className="text-label text-text-muted">
                  <th scope="col" className="py-1 text-start font-normal">
                    {t("debtors.department")}
                  </th>
                  <th scope="col" className="py-1 text-end font-normal">
                    {t("debtors.outstanding")}
                  </th>
                  <th scope="col" className="py-1 text-end font-normal">
                    {t("debtors.overdue")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {RECEIVABLE_DEPARTMENTS.map((d) => (
                  <tr key={d} className="border-t border-border">
                    <td className="py-1.5">
                      <Link
                        href={`/billing/receivables?i.f.department=${d}`}
                        className="text-primary hover:underline"
                      >
                        {t(`departments.${d}`)}
                      </Link>
                    </td>
                    <td className="py-1.5 text-end">
                      <MoneyText bani={debtors.byDepartment[d].outstandingBani} />
                    </td>
                    <td className="py-1.5 text-end">
                      <MoneyText bani={debtors.byDepartment[d].overdueBani} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {debtors.clients.length ? (
              <table className="mt-4 w-full text-body">
                <caption className="sr-only">{t("debtors.top")}</caption>
                <thead>
                  <tr className="text-label text-text-muted">
                    <th scope="col" className="py-1 text-start font-normal">
                      {t("debtors.client")}
                    </th>
                    <th scope="col" className="py-1 text-end font-normal">
                      {t("debtors.overdue")}
                    </th>
                    <th scope="col" className="py-1 text-end font-normal">
                      {t("debtors.since")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {debtors.clients.map((c) => (
                    <tr key={c.clientId} className="border-t border-border">
                      <td className="py-1.5">
                        <Link
                          href={`/billing/clients/${c.clientId}`}
                          className="text-primary hover:underline"
                        >
                          {c.clientName ?? "—"}
                        </Link>
                      </td>
                      <td className="py-1.5 text-end">
                        <MoneyText bani={c.overdueBani} />
                      </td>
                      <td className="py-1.5 text-end">
                        <DateText value={c.oldestDue} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="mt-4 text-secondary text-text-muted">{t("debtors.none")}</p>
            )}
          </Card>
        ) : null}

        {o.forecast ? (
          <Card title={t("forecast.title")} description={t("forecast.hint")}>
            <table className="w-full text-body">
              <caption className="sr-only">{t("forecast.title")}</caption>
              <thead>
                <tr className="text-label text-text-muted">
                  <th scope="col" className="py-1 text-start font-normal">
                    <span className="sr-only">{t("forecast.row")}</span>
                  </th>
                  {o.forecast.months.map((m) => (
                    <th key={m.month} scope="col" className="py-1 ps-4 text-end font-normal">
                      {month(m.month)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {FORECAST_ROWS.map(([key, pick]) => (
                  <tr
                    key={key}
                    className={
                      key === "net"
                        ? "border-t border-border-strong font-medium"
                        : "border-t border-border"
                    }
                  >
                    <th scope="row" className="py-1.5 text-start font-normal">
                      {t(`forecast.${key}`)}
                    </th>
                    {o.forecast!.months.map((m) => (
                      <td key={m.month} className="py-1.5 ps-4 text-end">
                        {/* Short amounts so three months fit (Max, 2026-12-14). */}
                        <MoneyText bani={pick(m)} compact />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-secondary text-text-muted">
              {t("forecast.atRisk")}{" "}
              <MoneyText bani={o.forecast.atRiskBani} toneNegative={false} compact />
              {" · "}
              {t("forecast.unscheduled")}{" "}
              <MoneyText bani={o.forecast.unscheduledMilestonesBani} compact />
              {o.forecast.uncategorizedDebitsBani > 0n ? (
                <>
                  {" · "}
                  {t("forecast.uncategorized")}{" "}
                  <MoneyText bani={o.forecast.uncategorizedDebitsBani} compact />
                </>
              ) : null}
            </p>
          </Card>
        ) : null}

        {o.accounting ? (
          <Card title={t("accounting.title")} description={t("accounting.hint")}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
              <div className="flex flex-col gap-0.5">
                <dt className="text-label text-text-muted">{t("accounting.lastClosed")}</dt>
                <dd>
                  {o.accounting.lastClosedMonth ? (
                    <Link
                      href={`/billing/periods/${o.accounting.lastClosedMonth.slice(0, 7)}`}
                      className="text-primary hover:underline"
                    >
                      {month(o.accounting.lastClosedMonth)}
                    </Link>
                  ) : (
                    "—"
                  )}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-label text-text-muted">{month(o.accounting.currentMonth)}</dt>
                <dd>
                  {o.accounting.currentMonthStatus ? (
                    <StatusBadge
                      domain="period"
                      status={o.accounting.currentMonthStatus as never}
                    />
                  ) : (
                    t("accounting.notStarted")
                  )}
                </dd>
              </div>
              <div className="flex flex-col gap-0.5">
                <dt className="text-label text-text-muted">{t("accounting.nextVat")}</dt>
                <dd>
                  {o.accounting.nextVatChange ? (
                    <Link href="/billing/settings/vat" className="text-primary hover:underline">
                      <DateText value={o.accounting.nextVatChange.validFrom} />
                    </Link>
                  ) : (
                    t("accounting.noVatChange")
                  )}
                </dd>
              </div>
            </dl>
            {o.accounting.months.length ? (
              <div className="mt-4">
                <BarChart
                  label={t("accounting.chart")}
                  data={o.accounting.months.map((m) => ({
                    month: month(m.month),
                    billed: toNumber(m.billedBani),
                    collected: toNumber(m.collectedBani),
                  }))}
                  categoryKey="month"
                  series={[
                    { key: "billed", label: t("accounting.billed") },
                    { key: "collected", label: t("accounting.collected") },
                  ]}
                  format="money"
                  height={220}
                />
              </div>
            ) : null}
          </Card>
        ) : null}

        {o.idle ? (
          <Card title={t("idle.title")} description={t("idle.hint")}>
            <BarChart
              label={t("idle.title")}
              data={o.idle.byMonth.map((m) => ({ month: month(m.month), days: m.idleDays }))}
              categoryKey="month"
              series={[{ key: "days", label: t("idle.days") }]}
              height={220}
            />
          </Card>
        ) : null}

        {o.projects ? (
          <Card title={t("projects.title")} description={t("projects.hint")}>
            {o.projects.length === 0 ? (
              <p className="text-secondary text-text-muted">{t("projects.none")}</p>
            ) : (
              <ul className="flex flex-col divide-y divide-border">
                {o.projects.map((p) => (
                  <li key={`${p.stage}-${p.status}`}>
                    <Link
                      href={`/projects?f.stage=${p.stage}&f.status=${p.status}`}
                      className="flex items-center justify-between gap-3 py-2 hover:text-primary"
                    >
                      <span className="flex items-center gap-2">
                        {tp(`stages.${p.stage}` as "stages.configuration")}
                        {p.status !== "active" ? (
                          <StatusBadge domain="project" status={p.status as never} />
                        ) : null}
                      </span>
                      <span className="font-medium numeric">{p.n}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        ) : null}

        {o.sales ? (
          <Card title={t("sales.title")} description={t("sales.hint")}>
            <ul className="flex flex-col divide-y divide-border" aria-label={t("sales.pipeline")}>
              {o.sales.pipeline.map((p) => (
                <li key={p.stage}>
                  <Link
                    href={`/sales?view=list&f.stage=${p.stage}`}
                    className="flex items-center justify-between gap-3 py-2 hover:text-primary"
                  >
                    <span>{ts(`stages.${p.stage}` as "stages.lead")}</span>
                    <span className="flex items-center gap-3">
                      <span className="text-text-muted">
                        <MoneyText bani={p.estimatedBani} />
                      </span>
                      <span className="font-medium numeric">{p.n}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {o.sales.leadsBySource.length ? (
              <p className="mt-3 text-secondary text-text-muted">
                {t("sales.bySource")}{" "}
                {o.sales.leadsBySource.map((r, i) => (
                  <span key={r.source ?? "none"}>
                    {i ? ", " : ""}
                    {r.source ? (
                      <Link
                        href={`/sales?view=list&f.created=${o.sales!.leadsSince}..&f.source=${r.source}`}
                        className="text-primary hover:underline"
                      >
                        {ts(`sources.${r.source}` as "sources.phone")} {r.n}
                      </Link>
                    ) : (
                      `${t("sales.noSource")} ${r.n}`
                    )}
                  </span>
                ))}
              </p>
            ) : null}
          </Card>
        ) : null}

        {credits || o.creditors.supplierOrders || o.creditors.lastMonthSpending ? (
          <Card title={t("creditors.title")} description={t("creditors.hint")}>
            {credits ? (
              <section aria-labelledby="overview-credits" className="flex flex-col gap-1">
                <h3 id="overview-credits" className="text-label text-text-muted">
                  {t("creditors.credits")}
                </h3>
                {credits.clients.length ? (
                  <ul className="flex flex-col">
                    {credits.clients.map((c) => (
                      <li key={c.clientId} className="flex justify-between gap-3 py-1">
                        <Link
                          href={`/billing/clients/${c.clientId}`}
                          className="text-primary hover:underline"
                        >
                          {c.clientName ?? "—"}
                        </Link>
                        <MoneyText bani={c.creditBani} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-secondary text-text-muted">{t("creditors.noCredits")}</p>
                )}
              </section>
            ) : null}
            {o.creditors.supplierOrders ? (
              <section aria-labelledby="overview-orders" className="mt-4 flex flex-col gap-1">
                <h3 id="overview-orders" className="text-label text-text-muted">
                  {t("creditors.orders")}
                </h3>
                {o.creditors.supplierOrders.length ? (
                  <ul className="flex flex-col">
                    {o.creditors.supplierOrders.map((s) => (
                      <li key={s.supplierId ?? "none"} className="flex justify-between gap-3 py-1">
                        <Link
                          href="/procurement/requests?tab=ordered"
                          className="text-primary hover:underline"
                        >
                          {s.supplierName ?? t("creditors.noSupplier")}
                        </Link>
                        <span className="numeric">
                          {s.late ? t("creditors.ordersLate", { n: s.n, late: s.late }) : s.n}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-secondary text-text-muted">{t("creditors.noOrders")}</p>
                )}
              </section>
            ) : null}
            {o.creditors.lastMonthSpending ? (
              <section aria-labelledby="overview-spending" className="mt-4 flex flex-col gap-1">
                <h3 id="overview-spending" className="text-label text-text-muted">
                  {t("creditors.spending")} · {month(o.creditors.lastMonthSpending.month)}
                </h3>
                {o.creditors.lastMonthSpending.byCategory.length ? (
                  <ul className="flex flex-col">
                    {o.creditors.lastMonthSpending.byCategory.map((c) => {
                      const m = o.creditors.lastMonthSpending!.month.slice(0, 7);
                      const href = c.categoryKey.startsWith("~")
                        ? c.categoryKey === "~client_payment"
                          ? `/bank/transactions?tab=matched&month=${m}`
                          : `/bank/transactions?tab=debits&month=${m}`
                        : `/bank/transactions?tab=matched&category=${c.categoryKey}&month=${m}`;
                      return (
                        <li key={c.categoryKey} className="flex justify-between gap-3 py-1">
                          <Link href={href} className="text-primary hover:underline">
                            {category(c.categoryKey)}
                          </Link>
                          <MoneyText bani={c.amountBani} />
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-secondary text-text-muted">{t("creditors.noSpending")}</p>
                )}
              </section>
            ) : null}
          </Card>
        ) : null}
      </div>

      {nothingVisible ? (
        <EmptyState icon={CalendarClock} title={t("nothing")} description={t("nothingHint")} />
      ) : null}
    </>
  );
}
