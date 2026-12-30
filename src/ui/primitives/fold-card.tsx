"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "../lib/cn";

export interface FoldCardProps {
  title: ReactNode;
  /** A short line under the title, seen while folded too. */
  description?: ReactNode;
  /** "none" for a table that reaches the card's edges. */
  padding?: "none" | "md";
  defaultOpen?: boolean;
  className?: string;
  /** Names the title that folds it for on-screen guides (ADR-105). */
  guideId?: string;
  "data-testid"?: string;
  children: ReactNode;
}

/**
 * A Card that folds under its title (native details/summary), for phone pages
 * that need the room (Max 2026-12-14). The content mounts only while open, so
 * a map inside sizes itself when it shows.
 */
export function FoldCard({
  title,
  description,
  padding = "md",
  defaultOpen = false,
  className,
  guideId,
  "data-testid": testId,
  children,
}: FoldCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      data-slot="fold-card"
      data-testid={testId}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={cn("group min-w-0 rounded-lg border border-border bg-surface", className)}
    >
      <summary
        data-guide={guideId}
        className="flex min-h-touch cursor-pointer list-none flex-wrap content-center items-center gap-x-4 px-card py-3 [&::-webkit-details-marker]:hidden"
      >
        <h2 className="min-w-0 flex-1 text-card-title text-text">{title}</h2>
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 text-text-muted transition-transform group-open:rotate-180"
        />
        {description ? (
          <span className="basis-full text-secondary text-text-muted">{description}</span>
        ) : null}
      </summary>
      {open ? (
        <div className={cn("min-w-0", padding === "md" && "px-card pb-card")}>{children}</div>
      ) : null}
    </details>
  );
}
