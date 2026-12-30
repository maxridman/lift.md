"use client";

import { useFormatter, useTranslations } from "next-intl";

import { EmptyState, SortTh, useRowSort } from "@/ui";

import type { LineUse } from "../service/budget";

/** What each purpose of one budget cost this month. */
export function SpendTable({ lines, hint }: { lines: LineUse["lines"]; hint: string }) {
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
