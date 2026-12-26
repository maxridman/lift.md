"use client";

import { Pencil } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  Field,
  PageHeader,
  SchemaFormDrawer,
  Select,
  useTableUrlState,
} from "@/ui";

import { FOREIGN_CURRENCIES, type ForeignCurrency } from "../engine/currencies";
import { setBankRatesSchema } from "../schemas";
import type { CurrentRates, RateDay } from "../service/rates";
import { RateCalculator, RatesTable, rateText } from "./rates-view";

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [50],
  defaultPageSize: 50,
});

/** Overview > Exchange Rates (ADR-107): today's rates, the calculator, the last 30 days. */
export function RatesScreen({
  rates,
  history,
  canSet,
  setAction,
}: {
  rates: CurrentRates;
  history: readonly RateDay[];
  canSet: boolean;
  setAction: (values: unknown) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("currency");
  const locale = useLocale();
  const [setting, setSetting] = useState(false);
  const [currency, setCurrency] = useState<ForeignCurrency>("EUR");
  const [state, setState] = useTableUrlState(tableDef);
  const text = (rate: string | null) => (rate ? rateText(rate, locale) : "—");
  const columns: DataTableColumn<RateDay>[] = [
    { id: "day", header: t("day"), cell: (r) => <DateText value={r.day} /> },
    { id: "official", header: t("official"), align: "end", cell: (r) => text(r.official) },
    { id: "buy", header: t("bankBuys"), align: "end", cell: (r) => text(r.buy) },
    { id: "sell", header: t("bankSells"), align: "end", cell: (r) => text(r.sell) },
  ];
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        actions={
          canSet ? (
            <Button
              iconLeft={<Pencil />}
              onClick={() => setSetting(true)}
              data-guide="currency.set-bank"
            >
              {t("setBank")}
            </Button>
          ) : undefined
        }
      />
      <div className="grid gap-section xl:grid-cols-2">
        <Card title={t("today")}>
          <RatesTable rates={rates} />
        </Card>
        <Card title={t("calculator")} description={t("calculatorHint")}>
          <RateCalculator rates={rates} />
        </Card>
      </div>
      <Card title={t("history")} description={t("historyHint")}>
        <div className="flex flex-col gap-3">
          <Field label={t("code")} className="max-w-48">
            <Select<ForeignCurrency>
              value={currency}
              onChange={(v) => v && setCurrency(v)}
              options={FOREIGN_CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
          </Field>
          <DataTable
            tableId="currency-history"
            label={t("history")}
            columns={columns}
            page={{ items: history.filter((r) => r.currency === currency), nextCursor: null }}
            getRowId={(r) => r.day}
            state={state}
            onStateChange={setState}
            status="ready"
            empty={{ title: t("empty") }}
          />
        </div>
      </Card>
      {setting ? (
        <SchemaFormDrawer
          open
          onOpenChange={setSetting}
          formId="bank-rates"
          title={t("setBank")}
          intro={t("setBankIntro")}
          schema={setBankRatesSchema}
          defaults={{
            day: rates.today,
            // Only today's own figures are filled in: yesterday's must not be saved as today's by mistake.
            rates: FOREIGN_CURRENCIES.map((code) => {
              const own = rates.bank.find((r) => r.currency === code && r.day === rates.today);
              return {
                currency: code,
                buy: own ? rateText(own.buy, locale) : "",
                sell: own ? rateText(own.sell, locale) : "",
              };
            }),
          }}
          fields={[
            { name: "day", label: t("day"), kind: "date", required: true, maxDate: rates.today },
            {
              name: "rates",
              label: t("bankName"),
              kind: "rows",
              rows: {
                legend: (i) => FOREIGN_CURRENCIES[i] ?? "",
                fields: [
                  { name: "buy", label: t("bankBuys") },
                  { name: "sell", label: t("bankSells") },
                ],
              },
            },
          ]}
          action={setAction}
          success={t("bankSaved")}
        />
      ) : null}
    </>
  );
}
