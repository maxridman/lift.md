"use client";

import { Wallet } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  KpiCard,
  PageHeader,
  ProgressBar,
  SchemaFormDrawer,
  SortTh,
  useRowSort,
} from "@/ui";

import { saveBudgetSchema } from "../schemas";
import type { AssistantUse, LineUse } from "../service/budget";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** Settings, AI Assistant (ADR-105): the month's cost against its budget. Never anyone's questions. */
export function AssistantSettingsScreen({ use, save }: { use: AssistantUse; save: Action }) {
  const t = useTranslations("assistant.settings");
  const tn = useTranslations("nav");
  const format = useFormatter();
  const [open, setOpen] = useState<null | "assistant" | "search">(null);
  const usd = (value: number, digits: number) =>
    format.number(value, { style: "currency", currency: "USD", minimumFractionDigits: digits });
  const spent = use.spentMicroUsd / 1_000_000;
  const reached = spent >= use.budgetUsd;
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <Button
            data-guide="assistant.budget"
            variant="secondary"
            iconLeft={<Wallet />}
            onClick={() => setOpen("assistant")}
          >
            {t("changeBudget")}
          </Button>
        }
      />
      {reached ? <Alert tone="warning" title={t("reached")} /> : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label={t("spent")}
          value={usd(spent, 2)}
          hint={
            <span className="flex w-full flex-col gap-2">
              {t("ofBudget", { budget: usd(use.budgetUsd, 0) })}
              <ProgressBar
                value={use.budgetUsd ? spent / use.budgetUsd : 1}
                label={t("budgetUsed")}
                className="w-full max-w-40"
              />
            </span>
          }
        />
        <KpiCard
          label={t("asked")}
          value={use.counts.asked}
          hint={t("people", { n: use.counts.people })}
        />
        <KpiCard
          label={t("answered")}
          value={use.counts.answered}
          hint={t("failed", { n: use.counts.failed })}
        />
        <KpiCard label={t("notCovered")} value={use.counts.notCovered} hint={t("notCoveredHint")} />
      </div>
      <Card title={t("lines")}>
        <SpendTable lines={use.lines} hint={t("noLinesHint")} />
      </Card>
      <Card
        title={t("search.title")}
        description={t("search.description")}
        actions={
          <Button
            data-guide="assistant.searchBudget"
            variant="secondary"
            iconLeft={<Wallet />}
            onClick={() => setOpen("search")}
          >
            {t("search.changeBudget")}
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          {use.search.spentMicroUsd / 1_000_000 >= use.search.budgetUsd ? (
            <Alert tone="warning" title={t("search.reached")} />
          ) : null}
          <p className="text-body text-text">
            {t("spent")}:{" "}
            <span className="font-medium numeric">
              {usd(use.search.spentMicroUsd / 1_000_000, 2)}
            </span>{" "}
            {t("ofBudget", { budget: usd(use.search.budgetUsd, 0) })}
          </p>
          <SpendTable lines={use.search.lines} hint={t("search.noLinesHint")} />
        </div>
      </Card>
      {open ? (
        <SchemaFormDrawer
          key={open}
          open
          onOpenChange={(o) => !o && setOpen(null)}
          formId={open === "search" ? "search-budget" : "assistant-budget"}
          title={t(open === "search" ? "search.changeBudget" : "changeBudget")}
          intro={t(open === "search" ? "search.budgetIntro" : "budgetIntro")}
          schema={saveBudgetSchema}
          defaults={{
            line: open,
            monthlyBudgetUsd: (open === "search" ? use.search : use).budgetUsd,
            version: (open === "search" ? use.search : use).version,
          }}
          fields={[
            {
              name: "monthlyBudgetUsd",
              label: t("budget"),
              kind: "int",
              required: true,
              hint: t(open === "search" ? "search.budgetHint" : "budgetHint"),
            },
          ]}
          action={save}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}

/** What each purpose of one budget cost this month. */
function SpendTable({ lines, hint }: { lines: LineUse["lines"]; hint: string }) {
  const t = useTranslations("assistant.settings");
  const format = useFormatter();
  const { rows, by } = useRowSort(lines, {
    purpose: (l) => t(`purposes.${l.purpose}`),
    model: (l) => l.model,
    calls: (l) => l.calls,
    cost: (l) => l.costMicroUsd,
  });
  if (lines.length === 0) return <EmptyState title={t("noLines")} description={hint} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-start text-table">
        <thead>
          <tr className="border-b border-border text-label text-text-muted">
            <SortTh {...by("purpose")} className="py-2 pe-4 font-medium">
              {t("purpose")}
            </SortTh>
            <SortTh {...by("model")} className="py-2 pe-4 font-medium">
              {t("model")}
            </SortTh>
            <SortTh {...by("calls")} align="end" className="py-2 pe-4 font-medium">
              {t("calls")}
            </SortTh>
            <SortTh {...by("cost")} align="end" className="py-2 font-medium">
              {t("cost")}
            </SortTh>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((line) => (
            <tr key={`${line.purpose}:${line.model}`}>
              <td className="py-2 pe-4">{t(`purposes.${line.purpose}`)}</td>
              <td className="py-2 pe-4 text-text-muted">{line.model}</td>
              <td className="py-2 pe-4 text-end numeric">{line.calls}</td>
              <td className="py-2 text-end numeric">
                {format.number(line.costMicroUsd / 1_000_000, {
                  style: "currency",
                  currency: "USD",
                  minimumFractionDigits: 4,
                })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
