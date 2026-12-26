"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  Card,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  MoneyText,
  PageHeader,
  SchemaFormDrawer,
  useTableUrlState,
} from "@/ui";

import { setBonusRateSchema } from "../schemas";
import type { BonusRateView } from "./view";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});

/**
 * Payroll settings (M8 phase 7, ADR-061): the bonus per credited
 * installation over time. "Set Bonus Rate" (payroll.write) starts a new
 * amount from a day; the one running ends the day before. 0 stops the bonus.
 */
export function PayrollSettingsScreen({
  rates,
  today,
  canWrite,
  setRate,
}: {
  rates: BonusRateView[];
  today: string;
  canWrite: boolean;
  setRate: Action;
}) {
  const t = useTranslations("payroll.settings");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(tableDef);
  const [open, setOpen] = useState(false);
  const sorted = [...rates].sort((a, b) => b.from.localeCompare(a.from));

  const columns: DataTableColumn<BonusRateView>[] = [
    {
      id: "amount",
      header: t("amount"),
      card: "title",
      hideable: false,
      align: "end",
      cell: (r) => <MoneyText bani={r.amountBani} />,
    },
    {
      id: "from",
      header: t("from"),
      card: "subtitle",
      nowrap: true,
      cell: (r) => <DateText value={r.from} />,
    },
    {
      id: "to",
      header: t("to"),
      nowrap: true,
      cell: (r) => (r.to ? <DateText value={r.to} /> : "—"),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      cell: (r) =>
        r.from <= today && (r.to === null || r.to > today) ? (
          <Badge tone="success">{t("current")}</Badge>
        ) : r.from > today ? (
          <Badge tone="info">{t("upcoming")}</Badge>
        ) : (
          <Badge tone="neutral">{t("past")}</Badge>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupPayroll") }, { label: t("title") }]}
        actions={
          canWrite ? (
            <Button
              data-guide="payroll.bonus"
              variant="primary"
              iconLeft={<Plus />}
              onClick={() => setOpen(true)}
            >
              {t("set")}
            </Button>
          ) : null
        }
      />
      <Card title={t("ratesTitle")} description={t("ratesHint")} padding="none">
        <DataTable
          tableId="payroll-bonus-rates"
          label={t("ratesTitle")}
          columns={columns}
          page={{ items: sorted, nextCursor: null }}
          getRowId={(r) => r.id}
          state={state}
          onStateChange={setState}
          status="ready"
          empty={{ title: t("empty"), description: t("emptyHint") }}
        />
      </Card>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="payroll-bonus-rate"
          title={t("set")}
          intro={t("setIntro")}
          schema={setBonusRateSchema}
          defaults={{ amountBani: null, from: today }}
          fields={[
            { name: "amountBani", label: t("amount"), kind: "money", required: true },
            { name: "from", label: t("fromLabel"), kind: "date", required: true },
          ]}
          action={setRate}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
