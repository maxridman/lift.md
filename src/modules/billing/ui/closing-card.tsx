"use client";

import { ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { formatMonth, type UiLocale } from "@/platform/dates";
import { Card, ProgressBar } from "@/ui";

export const CLOSING_STEPS = [
  "stopsToConfirm",
  "partsToApprove",
  "partsToPrice",
  "drafts",
  "notBilled",
  "undecided",
  "flagged",
  "openEdits",
  "notSent",
  "draftInvoices",
  "invoicesNotSent",
  "bankToReview",
] as const;
export type ClosingStep = (typeof CLOSING_STEPS)[number];

export interface ClosingMonth {
  /** "YYYY-MM" */
  month: string;
  statements: number;
  approved: number;
  /** Uploaded to e-Factura or exported, of the approved ones. */
  sent: number;
  /** What is left, with its list when the reader may open it. */
  left: { step: ClosingStep; n: number; href: string | null }[];
}

/** What is left before the billing month can close (the start page, ADR-117). */
export function ClosingCard({ closing }: { closing: ClosingMonth | null }) {
  const t = useTranslations("start.closing");
  const locale = useLocale() as UiLocale;
  if (!closing) {
    return (
      <Card title={t("title")}>
        <p className="text-secondary text-text-muted">{t("noMonth")}</p>
      </Card>
    );
  }
  const bars = [
    ["approved", closing.approved],
    ["sent", closing.sent],
  ] as const;
  // Every close blocker is a step, so nothing left means the month can close.
  const finished = closing.left.length === 0;
  return (
    <Card
      title={t("titleMonth", { month: formatMonth(closing.month, locale) })}
      description={finished ? t("ready") : t("hint")}
      actions={
        <Link
          href={`/billing/periods/${closing.month}`}
          className="text-label font-medium text-primary hover:underline"
        >
          {t("open")}
        </Link>
      }
    >
      <div className="flex flex-col gap-4">
        {bars.map(([key, done]) => (
          <div key={key} className="flex flex-col gap-1.5">
            <span className="flex justify-between gap-3 text-body">
              <span>{t(key)}</span>
              <span className="text-text-muted numeric">
                {t("of", { done, of: closing.statements })}
              </span>
            </span>
            <ProgressBar
              label={t(key)}
              value={closing.statements === 0 ? 0 : done / closing.statements}
            />
          </div>
        ))}
        {closing.left.length ? (
          <ul aria-label={t("left")} className="flex flex-col divide-y divide-border">
            {closing.left.map(({ step, n, href }) => {
              const row = (
                <>
                  <span className="min-w-0 flex-1">{t(`steps.${step}`)}</span>
                  <span className="font-medium numeric">{n}</span>
                </>
              );
              return (
                <li key={step}>
                  {href ? (
                    <Link
                      href={href}
                      className="flex items-center gap-3 py-2 text-body hover:text-primary"
                    >
                      {row}
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-text-subtle" />
                    </Link>
                  ) : (
                    <span className="flex items-center gap-3 py-2 text-body">{row}</span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}
