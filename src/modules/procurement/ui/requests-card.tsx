"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { Link } from "@/i18n/navigation";
import { Card, StatusBadge, type StatusOf } from "@/ui";

/** A purchase request as a short line on another page (elevator, project). */
export interface RequestChipView {
  id: string;
  number: string;
  status: StatusOf<"purchaseRequest">;
  /** What it buys, e.g. the first item and how many more. */
  summary: string;
}

/**
 * Purchase requests of an elevator or project (M4 phase 7). The number links
 * to the request when the reader may open procurement pages.
 */
export function RequestsCard({
  requests,
  linked,
  actions,
}: {
  requests: RequestChipView[];
  linked: boolean;
  actions?: ReactNode;
}) {
  const t = useTranslations("procurement.materials");
  return (
    <Card title={t("card")} aria-label={t("card")} actions={actions}>
      {requests.length === 0 ? (
        <p className="text-secondary text-text-muted">{t("none")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {requests.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              {linked ? (
                <Link
                  href={`/procurement/requests/${r.id}`}
                  className="font-medium text-primary numeric hover:underline"
                >
                  {r.number}
                </Link>
              ) : (
                <span className="font-medium numeric">{r.number}</span>
              )}
              <span className="min-w-0 flex-1 truncate text-body">{r.summary}</span>
              <StatusBadge domain="purchaseRequest" status={r.status} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
