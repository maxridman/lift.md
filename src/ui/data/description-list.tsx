import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export interface DescriptionItem {
  label: ReactNode;
  value: ReactNode;
  /** Span the full row (e.g. long notes). */
  wide?: boolean;
}

const cols = {
  1: "sm:grid-cols-1",
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-2 lg:grid-cols-3",
} as const;

export function DescriptionList({
  items,
  columns = 2,
  className,
}: {
  items: readonly DescriptionItem[];
  columns?: 1 | 2 | 3;
  className?: string;
}) {
  return (
    <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-4", cols[columns], className)}>
      {items.map((it, i) => (
        <div key={i} className={cn("flex min-w-0 flex-col gap-0.5", it.wide && "sm:col-span-full")}>
          <dt className="text-secondary text-text-muted">{it.label}</dt>
          <dd className="text-body break-words text-text">{it.value ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}
