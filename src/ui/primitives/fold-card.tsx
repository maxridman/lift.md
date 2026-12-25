"use client";

import { ChevronDown } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "../lib/cn";

export interface FoldCardProps {
  title: ReactNode;
  defaultOpen?: boolean;
  className?: string;
  /** Names the title that folds it for on-screen guides (ADR-105). */
  guideId?: string;
  children: ReactNode;
}

/**
 * A Card that folds under its title (native details/summary), for phone pages
 * that need the room (Max 2026-12-14). The content mounts only while open, so
 * a map inside sizes itself when it shows.
 */
export function FoldCard({
  title,
  defaultOpen = false,
  className,
  guideId,
  children,
}: FoldCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details
      data-slot="fold-card"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className={cn("group min-w-0 rounded-lg border border-border bg-surface", className)}
    >
      <summary
        data-guide={guideId}
        className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-4 px-card py-3 [&::-webkit-details-marker]:hidden"
      >
        <h2 className="text-card-title text-text">{title}</h2>
        <ChevronDown
          aria-hidden
          className="size-5 shrink-0 text-text-muted transition-transform group-open:rotate-180"
        />
      </summary>
      {open ? <div className="min-w-0 px-card pb-card">{children}</div> : null}
    </details>
  );
}
