import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export interface KpiCardProps {
  label: ReactNode;
  value: ReactNode;
  /** Small context line under the value, e.g. "12 elevators". */
  hint?: ReactNode;
  /** Change vs previous period; `good` decides the tone, not the sign. */
  delta?: { text: ReactNode; direction: "up" | "down"; good: boolean };
  href?: string;
  /** Link component (next-intl Link) supplied by the caller to keep this layer framework-free. */
  linkAs?: React.ElementType;
  icon?: ReactNode;
  className?: string;
}

export function KpiCard({
  label,
  value,
  hint,
  delta,
  href,
  linkAs,
  icon,
  className,
}: KpiCardProps) {
  const Root = (href ? (linkAs ?? "a") : "div") as React.ElementType;
  return (
    <Root
      {...(href ? { href } : {})}
      data-slot="kpi-card"
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-card",
        href &&
          "transition-colors duration-(--duration-fast) hover:border-border-strong hover:bg-surface-hover",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-label text-text-muted">{label}</span>
        {icon ? <span className="flex text-text-subtle [&_svg]:size-4">{icon}</span> : null}
      </div>
      <div className="text-kpi text-text numeric">{value}</div>
      {hint || delta ? (
        <div className="flex flex-wrap items-center gap-2 text-secondary">
          {delta ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 font-medium",
                delta.good ? "text-success" : "text-danger",
              )}
            >
              {delta.direction === "up" ? (
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              ) : (
                <ArrowDownRight aria-hidden="true" className="size-3.5" />
              )}
              {delta.text}
            </span>
          ) : null}
          {hint ? <span className="text-text-muted">{hint}</span> : null}
        </div>
      ) : null}
    </Root>
  );
}
