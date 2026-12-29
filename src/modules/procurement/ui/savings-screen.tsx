"use client";

import { PiggyBank, Scale, ShoppingCart } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link, useRouter } from "@/i18n/navigation";
import {
  Alert,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  KpiCard,
  MoneyText,
  PageHeader,
  Select,
  useTableUrlState,
} from "@/ui";

import type { SavingLine, SavingsReport } from "../service/savings";

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50],
  defaultPageSize: 50,
});

/** What choosing quotes saved in a year (ADR-109): an estimate, with what each figure is held against. */
export function SavingsScreen({
  report,
  years,
}: {
  report: SavingsReport;
  years: readonly number[];
}) {
  const t = useTranslations("procurement.savings");
  const tn = useTranslations("nav");
  const router = useRouter();
  const [state, setState] = useTableUrlState(tableDef);

  const columns: SortableColumn<SavingLine>[] = [
    {
      id: "item",
      header: t("item"),
      card: "title",
      hideable: false,
      sortValue: (l) => l.name,
      cell: (l) => <span className="font-medium">{l.name}</span>,
    },
    {
      id: "order",
      header: t("order"),
      card: "subtitle",
      nowrap: true,
      sortValue: (l) => l.number,
      cell: (l) => (
        <Link
          href={`/procurement/requests/${l.requestId}`}
          className="text-primary numeric hover:underline"
        >
          {l.number}
        </Link>
      ),
    },
    {
      id: "orderedAt",
      header: t("orderedAt"),
      nowrap: true,
      sortValue: (l) => l.orderedAt,
      cell: (l) => <DateText value={l.orderedAt} />,
    },
    { id: "seller", header: t("seller"), sortValue: (l) => l.seller, cell: (l) => l.seller },
    {
      id: "cost",
      header: t("cost"),
      align: "end",
      nowrap: true,
      sortValue: (l) => l.costBani,
      cell: (l) => (l.costBani === null ? "—" : <MoneyText bani={l.costBani} />),
    },
    {
      id: "reference",
      header: t("reference"),
      align: "end",
      sortValue: (l) => (l.reference ? l.referenceBani : null),
      cell: (l) =>
        l.reference && l.referenceBani !== null ? (
          <span className="flex flex-col items-end">
            <MoneyText bani={l.referenceBani} />
            <span className="text-secondary text-text-muted">
              {t(`references.${l.reference.kind}`, { seller: l.reference.seller })}
              {l.reference.day ? (
                <>
                  {", "}
                  <DateText value={l.reference.day} />
                </>
              ) : null}
            </span>
          </span>
        ) : (
          "—"
        ),
    },
    {
      id: "saved",
      header: t("saved"),
      card: "badge",
      align: "end",
      sortValue: (l) => l.savedBani,
      cell: (l) =>
        l.savedBani !== null ? (
          <MoneyText bani={l.savedBani} signDisplay="exceptZero" />
        ) : l.notCounted ? (
          <span className="text-secondary text-text-muted">{t(`reasons.${l.notCounted}`)}</span>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupProcurement") }, { label: t("title") }]}
        actions={
          years.length > 1 ? (
            <Select
              aria-label={t("year")}
              className="w-28"
              value={String(report.year)}
              onChange={(year) => year && router.push(`/procurement/savings?year=${year}`)}
              options={years.map((y) => ({ value: String(y), label: String(y) }))}
            />
          ) : null
        }
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <KpiCard
          label={t("savedIn", { year: String(report.year) })}
          value={<MoneyText bani={report.savedBani} signDisplay="exceptZero" />}
          icon={<PiggyBank />}
          hint={t("counted", { n: report.counted })}
        />
        <KpiCard
          label={t("spent")}
          value={<MoneyText bani={report.costBani} />}
          icon={<ShoppingCart />}
          hint={t("spentHint")}
        />
        <KpiCard
          label={t("notCounted")}
          value={report.notCounted}
          icon={<Scale />}
          hint={t("withoutQuote", { n: report.withoutQuote })}
        />
      </div>
      {report.truncated ? <Alert tone="warning">{t("truncated")}</Alert> : null}
      <DataTable
        tableId="procurement-savings"
        label={t("title")}
        columns={columns}
        rows={report.lines}
        getRowId={(l) => l.requestLineId}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty"), description: t("emptyHint") }}
      />
    </div>
  );
}
