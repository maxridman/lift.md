"use client";
import { CircleAlert, Inbox, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Button } from "../primitives/button";

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  icon?: LucideIcon;
  className?: string;
}

export function EmptyState({
  title,
  description,
  action,
  icon: Glyph = Inbox,
  className,
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-12 text-center",
        className,
      )}
    >
      <span className="flex size-10 items-center justify-center rounded-full bg-surface-muted text-text-subtle">
        <Glyph aria-hidden="true" className="size-5" />
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-card-title text-text">{title}</p>
        {description ? <p className="text-body text-text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export interface ErrorStateProps {
  title?: ReactNode;
  description?: ReactNode;
  /** Stable problem `code` (RFC 9457) and request id, shown for support. */
  code?: string;
  requestId?: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({
  title,
  description,
  code,
  requestId,
  onRetry,
  className,
}: ErrorStateProps) {
  const t = useTranslations("ui");
  return (
    <div
      role="alert"
      data-slot="error-state"
      className={cn(
        "flex flex-col items-center justify-center gap-3 px-6 py-12 text-center",
        className,
      )}
    >
      <span className="flex size-10 items-center justify-center rounded-full bg-danger-subtle text-danger">
        <CircleAlert aria-hidden="true" className="size-5" />
      </span>
      <div className="flex max-w-sm flex-col gap-1">
        <p className="text-card-title text-text">{title ?? t("error.title")}</p>
        <p className="text-body text-text-muted">{description ?? t("error.description")}</p>
        {code || requestId ? (
          <p className="text-secondary text-text-subtle numeric">
            {[code, requestId && t("error.requestId", { id: requestId })]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}
      </div>
      {onRetry ? (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          {t("retry")}
        </Button>
      ) : null}
    </div>
  );
}
