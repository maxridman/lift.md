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
} from "@/ui";

import { saveBudgetSchema } from "../schemas";
import type { AssistantUse } from "../service/budget";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** Settings, AI Assistant (ADR-105): the month's cost against its budget. Never anyone's questions. */
export function AssistantSettingsScreen({ use, save }: { use: AssistantUse; save: Action }) {
  const t = useTranslations("assistant.settings");
  const tn = useTranslations("nav");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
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
            onClick={() => setOpen(true)}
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
        {use.lines.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-table">
              <thead>
                <tr className="border-b border-border text-label text-text-muted">
                  <th className="py-2 pe-4 text-start font-medium">{t("purpose")}</th>
                  <th className="py-2 pe-4 text-start font-medium">{t("model")}</th>
                  <th className="py-2 pe-4 text-end font-medium">{t("calls")}</th>
                  <th className="py-2 text-end font-medium">{t("cost")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {use.lines.map((line) => (
                  <tr key={`${line.purpose}:${line.model}`}>
                    <td className="py-2 pe-4">{t(`purposes.${line.purpose}`)}</td>
                    <td className="py-2 pe-4 text-text-muted">{line.model}</td>
                    <td className="py-2 pe-4 text-end numeric">{line.calls}</td>
                    <td className="py-2 text-end numeric">
                      {usd(line.costMicroUsd / 1_000_000, 4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title={t("noLines")} description={t("noLinesHint")} />
        )}
      </Card>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="assistant-budget"
          title={t("changeBudget")}
          intro={t("budgetIntro")}
          schema={saveBudgetSchema}
          defaults={{ monthlyBudgetUsd: use.budgetUsd, version: use.version }}
          fields={[
            {
              name: "monthlyBudgetUsd",
              label: t("budget"),
              kind: "int",
              required: true,
              hint: t("budgetHint"),
            },
          ]}
          action={save}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
