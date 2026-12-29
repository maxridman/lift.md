"use client";

import { ArrowRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import { formatMonth, type UiLocale } from "@/platform/dates";
import {
  Button,
  Card,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  Field,
  Input,
  PageHeader,
  StatusBadge,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import type { PayrollMonthListItem } from "./view";

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Payroll months (M8 phase 7, ADR-061), newest first, and "Open month" for
 * any YYYY-MM: a month gets its row when it is first calculated or given a
 * line, so opening one changes nothing.
 */
export function PayrollMonthsScreen({
  months,
  suggested,
}: {
  months: PayrollMonthListItem[];
  /** "YYYY-MM" proposed in the month picker (the current month). */
  suggested: string;
}) {
  const t = useTranslations("payroll");
  const tn = useTranslations("nav");
  const locale = useLocale() as UiLocale;
  const router = useRouter();
  const [state, setState] = useTableUrlState(tableDef);
  const [month, setMonth] = useState(suggested);
  const valid = MONTH.test(month);

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<PayrollMonthListItem>[] = [
    {
      id: "month",
      header: t("months.month"),
      card: "title",
      hideable: false,
      nowrap: true,
      sortValue: (m) => m.month,
      cell: (m) => <span className="font-medium">{formatMonth(m.month, locale)}</span>,
    },
    {
      id: "status",
      header: t("months.status"),
      card: "badge",
      sortValue: (m) => statusLabel("payrollMonth", m.status),
      cell: (m) => <StatusBadge domain="payrollMonth" status={m.status} />,
    },
    {
      id: "generated",
      header: t("months.generatedAt"),
      nowrap: true,
      sortValue: (m) => m.generatedAt,
      cell: (m) => (m.generatedAt ? <DateText value={m.generatedAt} format="datetime" /> : "—"),
    },
    {
      id: "approved",
      header: t("months.approvedAt"),
      nowrap: true,
      sortValue: (m) => m.approvedAt,
      cell: (m) => (m.approvedAt ? <DateText value={m.approvedAt} format="datetime" /> : "—"),
    },
    {
      id: "paid",
      header: t("months.paidAt"),
      nowrap: true,
      sortValue: (m) => m.paidAt,
      cell: (m) => (m.paidAt ? <DateText value={m.paidAt} format="datetime" /> : "—"),
    },
    {
      id: "reopened",
      header: t("months.reopened"),
      align: "end",
      sortValue: (m) => m.reopenCount,
      cell: (m) => <span className="numeric">{m.reopenCount}</span>,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("months.title")}
        description={t("months.description")}
        breadcrumbs={[{ label: tn("groupPayroll") }, { label: t("months.title") }]}
      />
      <div className="flex flex-col gap-section">
        <Card title={t("months.openTitle")}>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid) router.push(`/payroll/${month}`);
            }}
          >
            <Field
              label={t("months.pick")}
              hint={t("months.pickHint")}
              error={valid ? undefined : t("months.pickInvalid")}
            >
              {(p) => (
                <Input
                  {...p}
                  type="month"
                  name="month"
                  value={month}
                  invalid={!valid}
                  onChange={(e) => setMonth(e.target.value)}
                />
              )}
            </Field>
            <Button
              data-guide="payroll.open"
              type="submit"
              variant="primary"
              iconRight={<ArrowRight />}
              disabled={!valid}
            >
              {t("months.open")}
            </Button>
          </form>
        </Card>
        <DataTable
          tableId="payroll-months"
          label={t("months.title")}
          columns={columns}
          rows={months}
          getRowId={(m) => m.month}
          state={state}
          onStateChange={setState}
          status="ready"
          rowHref={(m) => `/payroll/${m.month}`}
          linkAs={Link}
          empty={{ title: t("months.empty"), description: t("months.emptyHint") }}
        />
      </div>
    </>
  );
}
