/* Adapted from TailAdmin free v2.5.2 (MIT) breadcrumb.tsx. */
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

export function Breadcrumbs({ items }: { items: readonly BreadcrumbItem[] }) {
  const t = useTranslations("shell");
  if (items.length === 0) return null;
  return (
    <nav aria-label={t("breadcrumbs")}>
      <ol className="flex flex-wrap items-center gap-1 text-secondary text-text-muted">
        {items.map((it, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${it.label}-${i}`} className="flex items-center gap-1">
              {it.href && !last ? (
                <Link href={it.href} className="rounded-sm hover:text-text hover:underline">
                  {it.label}
                </Link>
              ) : (
                <span
                  aria-current={last ? "page" : undefined}
                  className={last ? "text-text" : undefined}
                >
                  {it.label}
                </span>
              )}
              {last ? null : (
                <ChevronRight aria-hidden="true" className="size-3.5 text-text-subtle" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
