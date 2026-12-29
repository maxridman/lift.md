"use client";

import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { formatMonth, type UiLocale } from "@/platform/dates";
import {
  buttonVariants,
  DataTable,
  type SortableColumn,
  DateText,
  MoneyText,
  PageHeader,
  StatusBadge,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import type { PeriodSummary } from "../service/statements";
import { periodTableDef } from "./table-defs";

/**
 * Billing months (M2 phase 7): each month's status and statements, newest
 * first. Every month up to the current one is listed; one never generated
 * shows Not Generated with a Generate button (CRM revision 2 PR F) that
 * opens the month, where the accountant generates it.
 */
export function PeriodsScreen({
  periods,
  canGenerate,
}: {
  periods: PeriodSummary[];
  canGenerate: boolean;
}) {
  const t = useTranslations("billing");
  const tn = useTranslations("nav");
  const locale = useLocale() as UiLocale;
  const [state, setState] = useTableUrlState(periodTableDef);

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<PeriodSummary>[] = [
    {
      id: "month",
      header: t("periods.month"),
      card: "title",
      hideable: false,
      nowrap: true,
      sortValue: (p) => p.month,
      cell: (p) => <span className="font-medium">{formatMonth(p.month, locale)}</span>,
    },
    {
      id: "status",
      header: t("periods.status"),
      card: "badge",
      sortValue: (p) => statusLabel("period", p.status),
      cell: (p) => <StatusBadge domain="period" status={p.status} />,
    },
    {
      id: "statements",
      header: t("periods.statements"),
      align: "end",
      card: "subtitle",
      sortValue: (p) => p.statements,
      cell: (p) => <span className="numeric">{p.statements}</span>,
    },
    {
      id: "drafts",
      header: t("periods.drafts"),
      align: "end",
      sortValue: (p) => p.drafts,
      cell: (p) => <span className="numeric">{p.drafts}</span>,
    },
    {
      id: "approved",
      header: t("periods.approved"),
      align: "end",
      sortValue: (p) => p.live,
      cell: (p) => <span className="numeric">{p.live}</span>,
    },
    {
      id: "flagged",
      header: t("periods.flagged"),
      align: "end",
      sortValue: (p) => p.flagged,
      cell: (p) => <span className="numeric">{p.flagged}</span>,
    },
    {
      id: "total",
      header: t("periods.total"),
      align: "end",
      sortValue: (p) => p.totalBani,
      cell: (p) => <MoneyText bani={p.totalBani} />,
    },
    {
      id: "generated",
      header: t("periods.generatedAt"),
      nowrap: true,
      sortValue: (p) => p.generatedAt,
      cell: (p) => (p.generatedAt ? <DateText value={p.generatedAt} format="datetime" /> : "—"),
    },
    ...(canGenerate
      ? [
          {
            id: "action",
            header: t("periods.action"),
            hideable: false,
            nowrap: true,
            sortable: false as const,
            cell: (p: PeriodSummary) =>
              p.status === "not_generated" ? (
                <Link
                  href={`/billing/periods/${p.month}`}
                  className={buttonVariants({ variant: "secondary", size: "sm" })}
                  aria-label={t("periods.generateFor", { month: formatMonth(p.month, locale) })}
                >
                  {t("periods.generate")}
                </Link>
              ) : null,
          } satisfies SortableColumn<PeriodSummary>,
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={t("periods.title")}
        description={t("periods.description")}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("periods.title") }]}
      />
      <DataTable
        tableId="billing-periods"
        label={t("periods.title")}
        columns={columns}
        rows={periods}
        getRowId={(p) => p.month}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(p) => `/billing/periods/${p.month}`}
        linkAs={Link}
        empty={{ title: t("periods.empty"), description: t("periods.emptyHint") }}
      />
    </>
  );
}
