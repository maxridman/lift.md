"use client";

import { ArrowRightLeft } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";

import { Link, useRouter } from "@/i18n/navigation";
import { formatDate, todayInChisinau } from "@/platform/dates";
import { buttonVariants, cn, Popover, PopoverContent, PopoverTrigger } from "@/ui";

import type { CurrentRates } from "../service/rates";
import { RateCalculator, RatesTable, shortText } from "./rates-view";

/** The two currencies always in sight in the top bar. */
const IN_BAR = ["EUR", "USD"] as const;

/**
 * Today's rates in the top bar of every window (Max 2026-12-26): our bank's
 * selling rate, which contracts follow, or the National Bank's until
 * today's is read or typed. Two decimals here (Max 2026-12-29); the popover
 * it opens has the full rates and the calculator.
 */
export function RatesButton({ rates }: { rates: CurrentRates }) {
  const t = useTranslations("currency");
  const locale = useLocale();
  const fromBank = IN_BAR.every((c) =>
    rates.bank.some((r) => r.currency === c && r.day === rates.today),
  );
  const shown = IN_BAR.flatMap((currency) => {
    const rate = fromBank
      ? rates.bank.find((r) => r.currency === currency)?.sell
      : rates.official.find((r) => r.currency === currency)?.rate;
    return rate ? [{ currency, text: shortText(rate, locale) }] : [];
  });
  // A phone has room for one figure: the euro.
  const euro = shown.find((r) => r.currency === "EUR");
  // An old National Bank rate (its site was down) carries its day.
  const day = fromBank ? undefined : rates.official.find((r) => r.day !== rates.today)?.day;
  const source = [t(fromBank ? "shortBank" : "shortOfficial"), day ? formatDate(day) : ""]
    .filter(Boolean)
    .join(" ");
  // A tab left open overnight must not show yesterday's rates as today's.
  const { refresh } = useRouter();
  useEffect(() => {
    const check = () => {
      if (!document.hidden && todayInChisinau(new Date()) !== rates.today) refresh();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [rates.today, refresh]);
  return (
    <Popover>
      <PopoverTrigger
        title={t("title")}
        data-testid="rates-open"
        className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "shrink-0 gap-2 px-2")}
      >
        {/* The name is the visible text with this before it: no aria-label, which must repeat it exactly. */}
        <span className="sr-only">{t("title")}</span>
        {euro ? (
          <span className="tabular-nums lg:hidden">€{euro.text}</span>
        ) : (
          <ArrowRightLeft className="lg:hidden" />
        )}
        <span className="hidden items-center gap-3 tabular-nums lg:flex">
          <span className="text-text-muted">{source}</span>
          {shown.map((r) => (
            <span key={r.currency}>
              {r.currency} {r.text}
            </span>
          ))}
          {shown.length === 0 ? <span aria-hidden>{t("title")}</span> : null}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-overlay max-w-md flex-col gap-4 p-4">
        <p className="text-card-title text-text">{t("title")}</p>
        <RatesTable rates={rates} />
        <RateCalculator rates={rates} />
        <Link
          href="/currency"
          className="text-label text-primary underline underline-offset-4"
          data-slot="rates-all"
        >
          {t("allRates")}
        </Link>
      </PopoverContent>
    </Popover>
  );
}
