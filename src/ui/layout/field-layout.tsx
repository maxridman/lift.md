"use client";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { buttonVariants } from "../primitives/button";
import { ToastProvider } from "../primitives/toast";
import { TooltipProvider } from "../primitives/tooltip";

/**
 * Field (mobile) layout: back + title top bar, single column, sticky bottom
 * actions. It stands outside AppShell, so it brings the toast and tooltip
 * providers its forms need.
 */
export function FieldLayout({
  title,
  subtitle,
  backHref,
  stickyActions,
  headerActions,
  children,
}: {
  title: ReactNode;
  /** On the right of the top bar, e.g. the account menu on the field home. */
  headerActions?: ReactNode;
  subtitle?: ReactNode;
  backHref?: string;
  stickyActions?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("shell");
  return (
    <TooltipProvider delay={300}>
      <ToastProvider>
        <div className="flex min-h-dvh flex-col bg-bg">
          <header className="dark sticky top-0 z-30 box-content flex h-topbar items-center gap-2 border-b border-border bg-chrome-topbar px-2 pt-safe">
            {backHref ? (
              <Link
                href={backHref}
                aria-label={t("back")}
                className={buttonVariants({ variant: "ghost", size: "icon" })}
              >
                <ArrowLeft />
              </Link>
            ) : null}
            <div className="flex min-w-0 flex-1 flex-col">
              <h1 className="truncate text-card-title text-text">{title}</h1>
              {subtitle ? (
                <p className="truncate text-secondary text-text-muted">{subtitle}</p>
              ) : null}
            </div>
            {headerActions ? (
              <div className="flex shrink-0 items-center">{headerActions}</div>
            ) : null}
          </header>
          <main id="main" className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 py-4">
            {children}
          </main>
          {stickyActions ? (
            <div className="sticky bottom-0 z-20 flex flex-col gap-2 border-t border-border bg-surface px-4 pt-3 pb-safe">
              {stickyActions}
            </div>
          ) : null}
        </div>
      </ToastProvider>
    </TooltipProvider>
  );
}
