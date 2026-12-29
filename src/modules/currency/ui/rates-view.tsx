"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import { formatAmount, fromBani, parseMoney, parseRateE6, toBani } from "@/platform/money";
import { formatDate } from "@/platform/dates";
import { DateText, Field, Input, Select, SortTh, useRowSort } from "@/ui";

import { FOREIGN_CURRENCIES, type ForeignCurrency } from "../engine/currencies";
import type { CurrentRates } from "../service/rates";

/** "18.801000" as "18,8010" (four decimals, as the National Bank writes it). */
export function rateText(rate: string, locale: string): string {
  const [whole, fraction = ""] = rate.split(".");
  const digits = fraction.replace(/0+$/, "").padEnd(4, "0");
  return `${whole}${locale === "en" ? "." : ","}${digits}`;
}

/** The same with two decimals, rounded, for the top bar. */
export function shortText(rate: string, locale: string): string {
  const text = formatAmount(toBani(100n, parseRateE6(rate) ?? 0n));
  return locale === "en" ? text.replace(",", ".") : text;
}

const cell = "px-2 py-1.5 text-end tabular-nums";
const head = "px-2 py-1.5 font-medium";

/** One rate; a day other than today is written under it. */
function Figure({ rate, day, today }: { rate: string; day: string; today: string }) {
  const locale = useLocale();
  return (
    <>
      {rateText(rate, locale)}
      {day === today ? null : (
        <span className="block text-secondary text-text-muted">
          <DateText value={day} />
        </span>
      )}
    </>
  );
}

/** The latest rates: the National Bank's, and our bank's for companies. */
export function RatesTable({ rates }: { rates: CurrentRates }) {
  const t = useTranslations("currency");
  const { today } = rates;
  const official = new Map(rates.official.map((r) => [r.currency, r]));
  const bank = new Map(rates.bank.map((r) => [r.currency, r]));
  const shown = FOREIGN_CURRENCIES.filter((c) => official.has(c) || bank.has(c));
  const { rows, by } = useRowSort(shown, {
    code: (c) => c,
    official: (c) => parseRateE6(official.get(c)?.rate ?? ""),
    buy: (c) => parseRateE6(bank.get(c)?.buy ?? ""),
    sell: (c) => parseRateE6(bank.get(c)?.sell ?? ""),
  });
  const typed = rates.bank.filter((r) => r.source === "typed").map((r) => r.currency);
  if (shown.length === 0) return <p className="text-body text-text-muted">{t("empty")}</p>;
  return (
    <div className="flex flex-col gap-2">
      <table className="w-full text-body text-text">
        <thead className="text-label text-text-muted">
          <tr className="border-b border-border">
            <SortTh {...by("code")} className="py-1.5 font-medium">
              {t("code")}
            </SortTh>
            <SortTh {...by("official")} align="end" className={head}>
              {t("official")}
            </SortTh>
            <SortTh {...by("buy")} align="end" className={head}>
              {t("bankBuys")}
            </SortTh>
            <SortTh {...by("sell")} align="end" className={head}>
              {t("bankSells")}
            </SortTh>
          </tr>
        </thead>
        <tbody>
          {rows.map((currency) => {
            const o = official.get(currency);
            const b = bank.get(currency);
            return (
              <tr key={currency} className="border-b border-border last:border-0">
                <th scope="row" className="py-1.5 text-start font-medium">
                  {currency}
                </th>
                <td className={cell}>
                  {o ? <Figure rate={o.rate} day={o.day} today={today} /> : "—"}
                </td>
                <td className={cell}>
                  {b ? <Figure rate={b.buy} day={b.day} today={today} /> : "—"}
                </td>
                <td className={cell}>
                  {b ? <Figure rate={b.sell} day={b.day} today={today} /> : "—"}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-secondary text-text-muted">
        {t("bankName")}
        {rates.bank.length === 0 ? `: ${t("bankMissing")}` : ". "}
        {rates.bank.some((r) => r.source === "feed") ? `${t("bankRead")} ` : null}
        {typed.length > 0 ? t("bankTyped", { codes: typed.join(", ") }) : null}
      </p>
      <p className="text-secondary text-text-muted">
        {t("todayIs")} <DateText value={today} />
      </p>
    </div>
  );
}

/** What the exchange is counted by: we buy (the bank sells), we sell, or the National Bank. */
const SIDES = ["buy", "sell", "official"] as const;
type Side = (typeof SIDES)[number];

function rateFor(
  rates: CurrentRates,
  currency: ForeignCurrency,
  side: Side,
): { rate: string; day: string } | null {
  if (side === "official") return rates.official.find((r) => r.currency === currency) ?? null;
  const bank = rates.bank.find((r) => r.currency === currency);
  return bank ? { rate: side === "buy" ? bank.sell : bank.buy, day: bank.day } : null;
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
  const used = rateFor(rates, currency, side);
  const e6 = used ? parseRateE6(used.rate) : null;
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
        {used
          ? t("byRate", { currency, rate: rateText(used.rate, locale), day: formatDate(used.day) })
          : t("noRate")}
      </p>
    </div>
  );
}
