"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { addDays, formatDate } from "@/platform/dates";
import {
  Card,
  DataTable,
  DateText,
  defineTableState,
  EmptyState,
  Field,
  LineChart,
  Select,
  type SortableColumn,
  Tabs,
  useTableUrlState,
} from "@/ui";

import { FOREIGN_CURRENCIES, type ForeignCurrency } from "../engine/currencies";
import type { RateDay } from "../service/rates";
import { rateText } from "./rates-view";

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50],
  defaultPageSize: 50,
});

const PERIODS = ["week", "month", "quarter", "year"] as const;
type Period = (typeof PERIODS)[number];
const DAYS: Record<Period, number> = { week: 7, month: 30, quarter: 91, year: 365 };

/** The bank's two lines keep their colours for the currencies it doesn't trade. */
const LINES = [
  { key: "sell", label: "bankSells", slot: 0 },
  { key: "official", label: "official", slot: 3 },
  { key: "buy", label: "bankBuys", slot: 1 },
] as const;

const figure = (rate: string | null) => (rate === null ? null : Number(rate));

/** One currency over a week, 30 days, a quarter or a year: the chart, and its days below. */
export function RatesHistory({ history, today }: { history: readonly RateDay[]; today: string }) {
  const t = useTranslations("currency");
  const locale = useLocale();
  const [currency, setCurrency] = useState<ForeignCurrency>("EUR");
  const [period, setPeriod] = useState<Period>("month");
  const [state, setState] = useTableUrlState(tableDef);
  const text = (rate: string | null) => (rate ? rateText(rate, locale) : "—");

  const rows = useMemo(() => {
    const after = addDays(today, -DAYS[period]);
    return history.filter((r) => r.currency === currency && r.day > after);
  }, [history, today, currency, period]);
  const points = useMemo(
    () =>
      rows
        .map((r) => ({
          day: formatDate(r.day),
          official: figure(r.official),
          buy: figure(r.buy),
          sell: figure(r.sell),
        }))
        .reverse(),
    [rows],
  );
  const lines = LINES.filter(({ key }) => points.some((p) => p[key] !== null));
  const format = useMemo(
    () => ({
      value: (n: number) => rateText(n.toFixed(6), locale),
      axis: (n: number) => axisText(n, locale),
    }),
    [locale],
  );

  /** Another list starts from its first page. */
  const firstPage = () => {
    if (state.cursor) setState({ ...state, cursor: null });
  };
  const columns: SortableColumn<RateDay>[] = [
    {
      id: "day",
      header: t("day"),
      sortValue: (r) => r.day,
      cell: (r) => <DateText value={r.day} />,
    },
    {
      id: "official",
      header: t("official"),
      align: "end",
      sortValue: (r) => figure(r.official),
      cell: (r) => text(r.official),
    },
    {
      id: "buy",
      header: t("bankBuys"),
      align: "end",
      sortValue: (r) => figure(r.buy),
      cell: (r) => text(r.buy),
    },
    {
      id: "sell",
      header: t("bankSells"),
      align: "end",
      sortValue: (r) => figure(r.sell),
      cell: (r) => text(r.sell),
    },
  ];
  return (
    <Card title={t("history")} description={t("historyHint")}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <Field label={t("code")} className="w-48">
            <Select<ForeignCurrency>
              value={currency}
              onChange={(v) => {
                if (!v) return;
                setCurrency(v);
                firstPage();
              }}
              options={FOREIGN_CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
          </Field>
          <Tabs
            panels={false}
            value={period}
            onValueChange={(value) => {
              setPeriod(value);
              firstPage();
            }}
            items={PERIODS.map((p) => ({ value: p, label: t(`periods.${p}`) }))}
          />
        </div>
        {points.length > 0 ? (
          <LineChart
            label={t("chartOf", { currency, period: t(`periods.${period}`) })}
            data={points}
            categoryKey="day"
            series={lines.map(({ key, label, slot }) => ({ key, label: t(label), slot }))}
            format={format}
            baseline="data"
            height={300}
          />
        ) : (
          <EmptyState title={t("empty")} />
        )}
        <DataTable
          tableId="currency-history"
          label={t("history")}
          columns={columns}
          rows={rows}
          getRowId={(r) => r.day}
          state={state}
          onStateChange={setState}
          status="ready"
          empty={{ title: t("empty") }}
        />
      </div>
    </Card>
  );
}

/** Two decimals, or up to four where the marks lie closer together. */
function axisText(value: number, locale: string): string {
  const text = value.toFixed(4).replace(/0{1,2}$/, "");
  return locale === "en" ? text : text.replace(".", ",");
}
