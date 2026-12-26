"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Card, DateText, EmptyState, MoneyText, PageHeader } from "@/ui";

/*
 * Offers waiting for a decision (M6 phase 5), oldest first, for whoever
 * approves offers. Each opens the opportunity's offers tab, where the
 * decision is made.
 */
export interface ApprovalView {
  id: string;
  number: string;
  version: number;
  opportunityId: string;
  opportunityNumber: string;
  title: string;
  grossBani: bigint | null;
  submittedAt: string | null;
  submittedBy: string | null;
}

export function ApprovalsScreen({ offers }: { offers: ApprovalView[] }) {
  const t = useTranslations("sales.approvals");
  const tn = useTranslations("nav");
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupSales") }, { label: t("title") }]}
      />
      {offers.length === 0 ? (
        <EmptyState title={t("empty")} description={t("emptyHint")} />
      ) : (
        <Card padding="none">
          <ul
            data-guide="approvals.list"
            className="flex flex-col divide-y divide-border"
            aria-label={t("title")}
          >
            {offers.map((o) => (
              <li
                key={o.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="flex flex-col gap-1">
                  <Link
                    href={`/sales/opportunities/${o.opportunityId}?tab=offers`}
                    className="text-body font-medium text-primary hover:underline"
                  >
                    {t("offer", { number: o.number, version: o.version })} · {o.title}
                  </Link>
                  <span className="text-secondary text-text-muted">
                    {o.opportunityNumber}
                    {o.submittedAt ? (
                      <>
                        {" · "}
                        <DateText value={o.submittedAt} format="datetime" />
                      </>
                    ) : null}
                    {o.submittedBy ? ` · ${o.submittedBy}` : ""}
                  </span>
                </div>
                {o.grossBani === null ? null : <MoneyText bani={o.grossBani} />}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}
