"use client";

import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Link } from "@/i18n/navigation";

export interface Crumb {
  label: string;
  /** Missing on a level without a page of its own. */
  href?: string;
}

/**
 * The one row above the list in Files (ADR-111): the way to the open folder,
 * whose name is the page's heading, and the buttons.
 */
export function FilesHeader({
  parents,
  title,
  description,
  actions,
}: {
  parents: readonly Crumb[];
  title: string;
  description?: ReactNode;
  actions: ReactNode;
}) {
  const t = useTranslations("shell");
  return (
    <header className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2">
          {parents.length > 0 ? (
            <nav aria-label={t("breadcrumbs")}>
              <ol className="flex flex-wrap items-center gap-x-2 text-section-title font-medium text-text-muted">
                {parents.map((c, i) => (
                  <li key={`${c.href ?? c.label}-${i}`} className="flex items-center gap-2">
                    {c.href ? (
                      <Link href={c.href} className="rounded-sm hover:text-text hover:underline">
                        {c.label}
                      </Link>
                    ) : (
                      <span>{c.label}</span>
                    )}
                    <ChevronRight className="size-4 shrink-0 text-text-subtle" aria-hidden />
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
          <h1 className="min-w-0 text-page-title break-words text-text">{title}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
      {description ? <p className="max-w-3xl text-body text-text-muted">{description}</p> : null}
    </header>
  );
}
