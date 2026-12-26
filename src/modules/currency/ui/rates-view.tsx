"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { formatAmount, fromBani, parseMoney, parseRateE6, toBani } from "@/platform/money";
import { DateText, Field, Input, Select } from "@/ui";

import { FOREIGN_CURRENCIES, type ForeignCurrency } from "../engine/currencies";
import type { CurrentRates } from "../service/rates";

/** "18.801000" as "18,8010" (four decimals, as the National Bank writes it). */
export function rateText(rate: string, locale: string): string {
  const [whole, fraction = ""] = rate.split(".");
  const digits = fraction.replace(/0+$/, "").padEnd(4, "0");
  return `${whole}${locale === "en" ? "." : ","}${digits}`;
}

/** The same with two decimals, rounded, for a phone's top bar. */
export function shortText(rate: string, locale: string): string {
  const text = formatAmount(toBani(100n, parseRateE6(rate) ?? 0n));
  return locale === "en" ? text.replace(",", ".") : text;
}

const cell = "px-2 py-1.5 text-end tabular-nums";

/** The latest rates: the National Bank's, and our bank's for companies. */
export function RatesTable({ rates }: { rates: CurrentRates }) {
  const t = useTranslations("currency");
  const locale = useLocale();
  const official = new Map(rates.official.map((r) => [r.currency, r]));
  const bank = new Map(rates.bank.map((r) => [r.currency, r]));
  const shown = FOREIGN_CURRENCIES.filter((c) => official.has(c) || bank.has(c));
  const officialDay = rates.official[0]?.day;
  const bankDay = rates.bank[0]?.day;
  if (shown.length === 0) return <p className="text-body text-text-muted">{t("empty")}</p>;
  const old = (day: string | undefined) => day !== undefined && day !== rates.today;
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full text-body text-text">
        <thead className="text-label text-text-muted">
          <tr className="border-b border-border">
            <th scope="col" className="py-1.5 text-start font-medium">
              {t("code")}
            </th>
            <th scope="col" className={`${cell} font-medium`}>
              {t("official")}
            </th>
            <th scope="col" className={`${cell} font-medium`}>
              {t("bankBuys")}
            </th>
            <th scope="col" className={`${cell} font-medium`}>
              {t("bankSells")}
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.map((currency) => {
            const o = official.get(currency);
            const b = bank.get(currency);
            return (
              <tr key={currency} className="border-b border-border last:border-0">
                <th scope="row" className="py-1.5 text-start font-medium">
                  {currency}
                </th>
                <td className={cell}>{o ? rateText(o.rate, locale) : "—"}</td>
                <td className={cell}>{b ? rateText(b.buy, locale) : "—"}</td>
                <td className={cell}>{b ? rateText(b.sell, locale) : "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-secondary text-text-muted">
        {t("bankName")}
        {": "}
        {bankDay ? <DateText value={bankDay} /> : t("bankMissing")}
        {old(bankDay) ? ` (${t("notToday")})` : null}
      </p>
      {officialDay ? (
        <p className="text-secondary text-text-muted">
          {t("officialName")}
          {": "}
          <DateText value={officialDay} />
          {old(officialDay) ? ` (${t("notToday")})` : null}
        </p>
      ) : null}
    </div>
  );
}

/** What the exchange is counted by: we buy (the bank sells), we sell, or the National Bank. */
const SIDES = ["buy", "sell", "official"] as const;
type Side = (typeof SIDES)[number];

function rateFor(rates: CurrentRates, currency: ForeignCurrency, side: Side): string | null {
  if (side === "official") return rates.official.find((r) => r.currency === currency)?.rate ?? null;
  const bank = rates.bank.find((r) => r.currency === currency);
  return (side === "buy" ? bank?.sell : bank?.buy) ?? null;
}

/** Counts a currency into lei and back; typing in one field fills the other. */
export function RateCalculator({ rates }: { rates: CurrentRates }) {
  const t = useTranslations("currency");
  const locale = useLocale();
  const [currency, setCurrency] = useState<ForeignCurrency>("EUR");
  const [side, setSide] = useState<Side>(rates.bank.length > 0 ? "buy" : "official");
  const [typed, setTyped] = useState<{ in: "foreign" | "lei"; text: string }>({
    in: "foreign",
    text: "100",
  });
  const rate = rateFor(rates, currency, side);
  const e6 = rate ? parseRateE6(rate) : null;
  const amount = parseMoney(typed.text);
  const bad = typed.text.trim() !== "" && (amount === null || amount < 0n);
  const other =
    e6 === null || amount === null || bad
      ? ""
      : formatAmount(typed.in === "foreign" ? toBani(amount, e6) : fromBani(amount, e6));
  const valueOf = (field: "foreign" | "lei") => (typed.in === field ? typed.text : other);
  const errorOf = (field: "foreign" | "lei") =>
    bad && typed.in === field ? t("badAmount") : undefined;
  return (
    <div className="flex flex-col gap-3" role="group" aria-label={t("calculator")}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("operation")} guideId="currency.operation">
          <Select<Side>
            value={side}
            onChange={(v) => v && setSide(v)}
            options={SIDES.map((s) => ({ value: s, label: t(`sides.${s}`) }))}
          />
        </Field>
        <Field label={t("code")} guideId="currency.code">
          <Select<ForeignCurrency>
            value={currency}
            onChange={(v) => v && setCurrency(v)}
            options={FOREIGN_CURRENCIES.map((c) => ({ value: c, label: c }))}
          />
        </Field>
        <Field
          label={t("amountIn", { currency })}
          error={errorOf("foreign")}
          guideId="currency.amount"
        >
          <Input
            inputMode="decimal"
            value={valueOf("foreign")}
            onChange={(e) => setTyped({ in: "foreign", text: e.currentTarget.value })}
          />
        </Field>
        <Field label={t("amountInLei")} error={errorOf("lei")}>
          <Input
            inputMode="decimal"
            value={valueOf("lei")}
            onChange={(e) => setTyped({ in: "lei", text: e.currentTarget.value })}
          />
        </Field>
      </div>
      <p role="status" className="text-secondary text-text-muted">
        {rate ? t("byRate", { currency, rate: rateText(rate, locale) }) : t("noRate")}
      </p>
    </div>
  );
}
