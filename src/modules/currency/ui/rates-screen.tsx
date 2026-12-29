"use client";

import { Pencil } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Button, Card, PageHeader, SchemaFormDrawer } from "@/ui";

import { FOREIGN_CURRENCIES } from "../engine/currencies";
import { setBankRatesSchema } from "../schemas";
import type { CurrentRates, RateDay } from "../service/rates";
import { RatesHistory } from "./rates-history";
import { RateCalculator, RatesTable } from "./rates-view";

/** Overview > Exchange Rates (ADR-107): today's rates, the calculator, the last year. */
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
  const [setting, setSetting] = useState(false);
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
      <RatesHistory history={history} today={rates.today} />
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
            // Never filled in: figures of one day must not be saved to another by mistake.
            rates: FOREIGN_CURRENCIES.map((code) => ({ currency: code, buy: "", sell: "" })),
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
