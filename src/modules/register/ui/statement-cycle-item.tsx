"use client";

import { Pencil } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatMonth, formatMonthRange, type UiLocale } from "@/platform/dates";
import { Button, SchemaFormDrawer } from "@/ui";

import { setStatementCycleSchema, STATEMENT_CYCLES } from "../schemas";
import { quarterEnd, quarterStart, statementCycle } from "./statement-cycle";

/** Quarters offered: the one before today's (its last act may be open still) to a year ahead. */
const QUARTER_OFFSETS = [-1, 0, 1, 2, 3, 4];

/**
 * A servicing contract's statement cycle (ADR-113): every month or once a
 * quarter, with the change already entered, and the drawer that changes it
 * from the start of a quarter.
 */
export function StatementCycleItem({
  contractId,
  periods,
  today,
  change,
}: {
  contractId: string;
  periods: readonly { from: string; until: string | null }[];
  today: string;
  /** Present only with register.contract.write on a contract in force. */
  change?: (values: unknown) => Promise<ActionResult<void>>;
}) {
  const t = useTranslations("register.contract.cycle");
  const locale = useLocale() as UiLocale;
  const [open, setOpen] = useState(false);
  const { now, next } = statementCycle(periods, today);
  const settled = next?.cycle ?? now;
  // In a quarter's first month the change is usually for that quarter, later for the next one.
  const start = quarterStart(today, today.slice(5, 7) === quarterStart(today).slice(5, 7) ? 0 : 1);
  return (
    <span className="flex flex-wrap items-center gap-2">
      <span>
        {t(`options.${now}`)}
        {next ? (
          <span className="text-text-muted">
            {" · "}
            {t(`next.${next.cycle}`, { month: formatMonth(next.from, locale) })}
          </span>
        ) : null}
      </span>
      {change ? (
        <Button
          data-guide="contracts.cycle"
          size="sm"
          variant="ghost"
          iconLeft={<Pencil />}
          onClick={() => setOpen(true)}
        >
          {t("change")}
        </Button>
      ) : null}
      {change && open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="statement-cycle"
          title={t("title")}
          intro={t("intro")}
          schema={setStatementCycleSchema}
          defaults={{
            contractId,
            cycle: settled === "month" ? "quarter" : "month",
            fromMonth: start,
          }}
          fields={[
            {
              name: "cycle",
              label: t("label"),
              kind: "select",
              required: true,
              options: STATEMENT_CYCLES.map((c) => ({ value: c, label: t(`options.${c}`) })),
            },
            {
              name: "fromMonth",
              label: t("from"),
              kind: "select",
              required: true,
              hint: t("fromHint"),
              options: QUARTER_OFFSETS.map((n) => quarterStart(today, n)).map((q) => ({
                value: q,
                label: formatMonthRange(q, quarterEnd(q), locale),
              })),
            },
          ]}
          action={change}
          success={t("saved")}
        />
      ) : null}
    </span>
  );
}
