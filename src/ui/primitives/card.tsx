/* Adapted from TailAdmin free v2.5.2 (MIT) card.tsx with lift.md props. */
import type { ComponentProps, ReactNode } from "react";
import { cn } from "../lib/cn";

export interface CardProps extends Omit<ComponentProps<"section">, "title"> {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  padding?: "none" | "md";
}

export function Card({
  title,
  description,
  actions,
  padding = "md",
  className,
  children,
  ...props
}: CardProps) {
  const hasHeader = title || actions;
  return (
    <section
      data-slot="card"
      className={cn("flex min-w-0 flex-col rounded-lg border border-border bg-surface", className)}
      {...props}
    >
      {hasHeader ? (
        <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-card pt-card">
          <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
            {title ? <h2 className="text-card-title text-text">{title}</h2> : null}
            {description ? <p className="text-secondary text-text-muted">{description}</p> : null}
          </div>
          {actions ? (
            <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </header>
      ) : null}
      <div
        className={cn(
          "min-w-0 flex-1",
          padding === "md" ? "p-card" : undefined,
          hasHeader && padding === "md" ? "pt-4" : undefined,
        )}
      >
        {children}
      </div>
    </section>
  );
}
