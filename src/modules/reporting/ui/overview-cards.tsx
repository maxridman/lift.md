"use client";

import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { formatMonth, type UiLocale } from "@/platform/dates";
import { BarChart, Card, DateText, MoneyText, StatusBadge } from "@/ui";

import { AGING_BUCKETS } from "../engine/aging";
import type { StartFigures } from "../service/overview";
import { DebtorDepartments, TopDebtors } from "./debtor-tables";

/*
 * The management cards of the start page (M7 phase 7, ADR-060, ADR-117):
 * debtors, forecast, accounting, idle days, projects, sales and what the
 * company owes. Each figure links to the list it came from, already filtered.
 */
type Shown<K extends keyof StartFigures> = NonNullable<StartFigures[K]>;

/** "December 2026" from a "YYYY-MM-01" day. */
export function useMonthName() {
  const locale = useLocale() as UiLocale;
  return (m: string) => formatMonth(m.slice(0, 7), locale);
}

export function DebtorsCard({ debtors }: { debtors: Shown<"debtors"> }) {
  const t = useTranslations("overview");
  return (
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
      <DebtorDepartments byDepartment={debtors.byDepartment} />
      {debtors.clients.length ? (
        <TopDebtors clients={debtors.clients} />
      ) : (
        <p className="mt-4 text-secondary text-text-muted">{t("debtors.none")}</p>
      )}
    </Card>
  );
}

type ForecastMonth = NonNullable<StartFigures["forecast"]>["months"][number];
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

export function ForecastCard({ forecast }: { forecast: Shown<"forecast"> }) {
  const t = useTranslations("overview");
  const month = useMonthName();
  return (
    <Card title={t("forecast.title")} description={t("forecast.hint")}>
      <table className="w-full text-body">
        <caption className="sr-only">{t("forecast.title")}</caption>
        <thead>
          <tr className="text-label text-text-muted">
            <th scope="col" className="py-1 text-start font-normal">
              <span className="sr-only">{t("forecast.row")}</span>
            </th>
            {forecast.months.map((m) => (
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
              {forecast.months.map((m) => (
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
        {t("forecast.atRisk")} <MoneyText bani={forecast.atRiskBani} toneNegative={false} compact />
        {" · "}
        {t("forecast.unscheduled")} <MoneyText bani={forecast.unscheduledMilestonesBani} compact />
        {forecast.uncategorizedDebitsBani > 0n ? (
          <>
            {" · "}
            {t("forecast.uncategorized")}{" "}
            <MoneyText bani={forecast.uncategorizedDebitsBani} compact />
          </>
        ) : null}
      </p>
    </Card>
  );
}

type BillingMonth = Shown<"accounting">["months"][number];

/** Billed and collected per month, side by side. */
export function BilledChart({ months }: { months: readonly BillingMonth[] }) {
  const t = useTranslations("overview");
  const month = useMonthName();
  return (
    <BarChart
      label={t("accounting.chart")}
      data={months.map((m) => ({
        month: month(m.month),
        billed: Number(m.billedBani),
        collected: Number(m.collectedBani),
      }))}
      categoryKey="month"
      series={[
        { key: "billed", label: t("accounting.billed") },
        { key: "collected", label: t("accounting.collected") },
      ]}
      format="money"
      height={220}
    />
  );
}

export function AccountingCard({ accounting }: { accounting: Shown<"accounting"> }) {
  const t = useTranslations("overview");
  const month = useMonthName();
  return (
    <Card title={t("accounting.title")} description={t("accounting.hint")}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        <div className="flex flex-col gap-0.5">
          <dt className="text-label text-text-muted">{t("accounting.lastClosed")}</dt>
          <dd>
            {accounting.lastClosedMonth ? (
              <Link
                href={`/billing/periods/${accounting.lastClosedMonth.slice(0, 7)}`}
                className="text-primary hover:underline"
              >
                {month(accounting.lastClosedMonth)}
              </Link>
            ) : (
              "—"
            )}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-label text-text-muted">{month(accounting.currentMonth)}</dt>
          <dd>
            {accounting.currentMonthStatus ? (
              <StatusBadge domain="period" status={accounting.currentMonthStatus as never} />
            ) : (
              t("accounting.notStarted")
            )}
          </dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-label text-text-muted">{t("accounting.nextVat")}</dt>
          <dd>
            {accounting.nextVatChange ? (
              <Link href="/billing/settings/vat" className="text-primary hover:underline">
                <DateText value={accounting.nextVatChange.validFrom} />
              </Link>
            ) : (
              t("accounting.noVatChange")
            )}
          </dd>
        </div>
      </dl>
      {accounting.months.length ? (
        <div className="mt-4">
          <BilledChart months={accounting.months} />
        </div>
      ) : null}
    </Card>
  );
}

export function IdleDaysCard({ idle }: { idle: Shown<"idle"> }) {
  const t = useTranslations("overview");
  const month = useMonthName();
  return (
    <Card title={t("idle.title")} description={t("idle.hint")}>
      <BarChart
        label={t("idle.title")}
        data={idle.byMonth.map((m) => ({ month: month(m.month), days: m.idleDays }))}
        categoryKey="month"
        series={[{ key: "days", label: t("idle.days") }]}
        height={220}
      />
    </Card>
  );
}

export function ProjectsCard({ projects }: { projects: Shown<"projects"> }) {
  const t = useTranslations("overview");
  const tp = useTranslations("projects");
  return (
    <Card title={t("projects.title")} description={t("projects.hint")}>
      {projects.length === 0 ? (
        <p className="text-secondary text-text-muted">{t("projects.none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {projects.map((p) => (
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
  );
}

export function SalesCard({ sales }: { sales: Shown<"sales"> }) {
  const t = useTranslations("overview");
  const ts = useTranslations("sales");
  return (
    <Card title={t("sales.title")} description={t("sales.hint")}>
      <ul className="flex flex-col divide-y divide-border" aria-label={t("sales.pipeline")}>
        {sales.pipeline.map((p) => (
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
      {sales.leadsBySource.length ? (
        <p className="mt-3 text-secondary text-text-muted">
          {t("sales.bySource")}{" "}
          {sales.leadsBySource.map((r, i) => (
            <span key={r.source ?? "none"}>
              {i ? ", " : ""}
              {r.source ? (
                <Link
                  href={`/sales?view=list&f.created=${sales.leadsSince}..&f.source=${r.source}`}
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
  );
}

export function CreditorsCard({
  creditors,
  categoryNames,
}: {
  creditors: StartFigures["creditors"];
  /** Bank category names by code. */
  categoryNames: Record<string, string>;
}) {
  const t = useTranslations("overview");
  const month = useMonthName();
  const { credits } = creditors;
  const category = (key: string) =>
    key.startsWith("~")
      ? t(`categories.${key.slice(1)}` as "categories.none")
      : (categoryNames[key] ?? key);
  return (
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
      {creditors.supplierOrders ? (
        <section aria-labelledby="overview-orders" className="mt-4 flex flex-col gap-1">
          <h3 id="overview-orders" className="text-label text-text-muted">
            {t("creditors.orders")}
          </h3>
          {creditors.supplierOrders.length ? (
            <ul className="flex flex-col">
              {creditors.supplierOrders.map((s) => (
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
      {creditors.lastMonthSpending ? (
        <section aria-labelledby="overview-spending" className="mt-4 flex flex-col gap-1">
          <h3 id="overview-spending" className="text-label text-text-muted">
            {t("creditors.spending")} · {month(creditors.lastMonthSpending.month)}
          </h3>
          {creditors.lastMonthSpending.byCategory.length ? (
            <ul className="flex flex-col">
              {creditors.lastMonthSpending.byCategory.map((c) => {
                const m = creditors.lastMonthSpending!.month.slice(0, 7);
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
  );
}
