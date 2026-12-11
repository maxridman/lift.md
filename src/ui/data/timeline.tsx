import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export interface TimelineItem {
  id: string;
  /** Already formatted (DateText). */
  at: ReactNode;
  actor?: ReactNode;
  /** Short kind label or badge. */
  kind?: ReactNode;
  summary: ReactNode;
  icon?: ReactNode;
  tone?: "neutral" | "primary" | "warning" | "danger" | "success";
}

const dot = {
  neutral: "bg-surface-muted text-text-muted",
  primary: "bg-primary-solid text-on-primary",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
  success: "bg-success-subtle text-success",
} as const;

/** Vertical activity feed (elevator history, audit). Newest first. */
export function Timeline({
  items,
  footer,
}: {
  items: readonly TimelineItem[];
  footer?: ReactNode;
}) {
  return (
    <div className="flex flex-col">
      <ol className="flex flex-col">
        {items.map((it, i) => (
          <li key={it.id} className="relative flex gap-3 pb-5 last:pb-0">
            {i < items.length - 1 ? (
              <span
                aria-hidden="true"
                className="absolute start-3.5 top-8 bottom-0 w-px bg-border"
              />
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-full [&_svg]:size-3.5",
                dot[it.tone ?? "neutral"],
              )}
            >
              {it.icon}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-secondary text-text-muted">
                {it.kind}
                <span>{it.at}</span>
                {it.actor ? <span>· {it.actor}</span> : null}
              </div>
              <div className="text-body text-text">{it.summary}</div>
            </div>
          </li>
        ))}
      </ol>
      {footer ? <div className="pt-4">{footer}</div> : null}
    </div>
  );
}
