import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { MoneyText } from "./money-text";

export interface FinancialRow {
  label: ReactNode;
  bani: bigint | number;
  emphasis?: boolean;
  tone?: "default" | "danger" | "success";
}

/** Net, VAT, total, paid, outstanding: label left, amount right, totals emphasised. */
export function FinancialSummary({
  rows,
  className,
}: {
  rows: readonly FinancialRow[];
  className?: string;
}) {
  return (
    <dl className={cn("flex flex-col", className)}>
      {rows.map((r, i) => (
        <div
          key={i}
          className={cn(
            "flex items-baseline justify-between gap-4 py-1.5",
            r.emphasis && "mt-1 border-t border-border pt-2.5 font-semibold",
          )}
        >
          <dt className={cn("text-body", r.emphasis ? "text-text" : "text-text-muted")}>
            {r.label}
          </dt>
          <dd
            className={cn(
              "text-body text-text",
              r.tone === "danger" && "[&_[data-slot=money]]:text-danger",
              r.tone === "success" && "[&_[data-slot=money]]:text-success",
            )}
          >
            <MoneyText bani={r.bani} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
