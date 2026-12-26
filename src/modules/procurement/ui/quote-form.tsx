"use client";

import { useFormatter, useTranslations } from "next-intl";

import type { OfficialRateView } from "@/modules/currency";
import type { ActionResult } from "@/platform/action";
import { formatAmount, formatPercentBp } from "@/platform/money";
import { type FieldSpec, SchemaFormDrawer, sortByLabel } from "@/ui";

import { CONDITIONS, CURRENCIES, ORIGINS, VAT_MODES } from "../engine/landed-cost";
import { createQuoteSchema, updateQuoteSchema } from "../schemas";
import type { OfferView } from "../service/part-search";
import type { QuoteView } from "../service/quotes";
import { trimZeros } from "./view";

/** An item of the request, as a quote prices it. */
export interface QuoteItem {
  id: string;
  name: string;
  quantity: string;
  unit: string;
}

/** An offer found on the web for one item, to be checked and saved by a person (ADR-108). */
export interface QuoteDraft {
  offer: OfferView;
  lineId: string;
  /** What the page said, kept with the quote. */
  note: string;
}

const ORIGIN_NAMES: readonly (readonly [string, RegExp])[] = [
  ["china", /china|hong ?kong|中国|кита/i],
  ["turkey", /turkey|t[üu]rkiye|turcia|турци/i],
];
const originIn = (country: string | null) =>
  ORIGIN_NAMES.find(([, name]) => country && name.test(country))?.[0] ?? "";

/** Only what the page says is filled in: a price that isn't clear stays empty, not guessed. */
function defaultsFrom(
  draft: QuoteDraft,
  requestId: string,
  today: string,
  items: readonly QuoteItem[],
) {
  const { offer, lineId, note } = draft;
  const blank = defaultsOf(null, requestId, today, items);
  const domestic = offer.price?.currency === "MDL";
  return {
    ...blank,
    sellerName: offer.seller ?? offer.site,
    link: offer.url,
    note,
    supply: domestic ? "domestic" : "import",
    currency: offer.price?.currency ?? "USD",
    lines: blank.lines.map((l) =>
      l.requestLineId === lineId
        ? {
            ...l,
            unitPrice: offer.price?.amount ?? "",
            condition: offer.condition,
            origin: originIn(offer.country),
          }
        : l,
    ),
  };
}

const amount = (minor: bigint | null) => (minor === null ? "" : formatAmount(minor));

/** The form's starting values: a quote as it is, or an import from China in dollars. */
function defaultsOf(
  quote: QuoteView | null,
  requestId: string,
  today: string,
  items: readonly QuoteItem[],
) {
  if (!quote) {
    return {
      requestId,
      supplierId: null,
      sellerName: "",
      supply: "import",
      vatMode: "included",
      currency: "USD",
      fxRate: "",
      fxDate: today,
      link: "",
      toBorder: "",
      insurance: "",
      lines: items.map((i) => ({
        requestLineId: i.id,
        unitPrice: "",
        quantity: trimZeros(i.quantity),
        condition: "unknown",
        tariffCode: "",
        origin: "china",
        duty: "",
      })),
    };
  }
  const own = new Map(quote.lines.map((l) => [l.requestLineId, l]));
  return {
    id: quote.id,
    version: quote.version,
    supplierId: quote.supplierId,
    sellerName: quote.sellerName ?? "",
    supply: quote.supply,
    vatMode: quote.vatMode,
    currency: quote.currency,
    // Empty again for the bank's rate, so another currency or day takes its own.
    fxRate: quote.fxTyped ? trimZeros(quote.fxRate) : "",
    fxDate: quote.fxDate,
    link: quote.link ?? "",
    toBorder: amount(quote.toBorderMinor),
    insurance: amount(quote.insuranceMinor),
    inlandBani: quote.inlandBani,
    brokerBani: quote.brokerBani,
    bankBani: quote.bankBani,
    deliveryDays: quote.deliveryDays,
    validUntil: quote.validUntil,
    note: quote.note ?? "",
    lines: items.map((i) => {
      const l = own.get(i.id);
      return {
        requestLineId: i.id,
        unitPrice: amount(l?.unitPriceMinor ?? null),
        quantity: trimZeros(l?.quantity ?? i.quantity),
        condition: l?.condition ?? "unknown",
        tariffCode: l?.tariffCode ?? "",
        origin: l?.origin ?? "",
        duty: l?.dutyTyped && l.dutyBp !== null ? formatPercentBp(l.dutyBp) : "",
      };
    }),
  };
}

/** Adds or changes one supplier's quote (ADR-106). Mounted when it opens. */
export function QuoteForm({
  onOpenChange,
  requestId,
  today,
  items,
  suppliers,
  rates,
  quote,
  draft = null,
  action,
}: {
  onOpenChange: (open: boolean) => void;
  requestId: string;
  today: string;
  items: readonly QuoteItem[];
  suppliers: { value: string; label: string }[];
  /** The National Bank's latest rates. */
  rates: readonly OfficialRateView[];
  quote: QuoteView | null;
  /** Fills in a new quote. */
  draft?: QuoteDraft | null;
  action: (values: unknown) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("procurement.quotes");
  const imported = (v: Record<string, unknown>) => v.supply === "import";
  const domestic = (v: Record<string, unknown>) => !imported(v);
  const foreign = (v: Record<string, unknown>) => v.currency !== "MDL";
  const unknown = t("emptyUnknown");
  const format = useFormatter();
  // One field, whose hint names the bank's rate of the chosen currency.
  const rateFields = CURRENCIES.filter((c) => c !== "MDL").map((currency): FieldSpec => {
    const bank = rates.find((r) => r.currency === currency);
    return {
      name: "fxRate",
      label: t("fxRate"),
      hint: bank
        ? t("fxBankHint", {
            currency,
            rate: trimZeros(bank.rate),
            day: format.dateTime(new Date(`${bank.day}T12:00:00Z`), { dateStyle: "short" }),
          })
        : t("fxHint"),
      required: !bank,
      when: (v) => v.currency === currency,
    };
  });

  const lineFields = (forImport: boolean): FieldSpec[] => [
    { name: "unitPrice", label: t("unitPrice"), hint: t("unitPriceHint") },
    { name: "quantity", label: t("toBuy"), hint: t("toBuyHint"), required: true },
    {
      name: "condition",
      label: t("condition"),
      kind: "select",
      options: CONDITIONS.map((c) => ({ value: c, label: t(`conditions.${c}`) })),
    },
    ...(forImport
      ? [
          {
            name: "origin",
            label: t("origin"),
            kind: "select" as const,
            options: [
              { value: "", label: t("notKnownOption") },
              ...ORIGINS.map((o) => ({ value: o, label: t(`origins.${o}`) })),
            ],
          },
          { name: "tariffCode", label: t("tariffCode"), hint: t("tariffHint") },
          { name: "duty", label: t("duty"), hint: t("dutyHint") },
        ]
      : []),
  ];
  const lines = (forImport: boolean): FieldSpec => ({
    name: "lines",
    label: t("items"),
    kind: "rows",
    when: forImport ? imported : domestic,
    rows: {
      legend: (i) => {
        const item = items[i];
        return item ? `${item.name} · ${trimZeros(item.quantity)} ${item.unit}` : "";
      },
      fields: lineFields(forImport),
    },
  });

  return (
    <SchemaFormDrawer
      open
      onOpenChange={onOpenChange}
      formId="purchase-quote"
      title={quote ? t("editTitle", { seller: quote.seller }) : t("add")}
      intro={t("formIntro")}
      schema={quote ? updateQuoteSchema : createQuoteSchema}
      defaults={
        draft
          ? defaultsFrom(draft, requestId, today, items)
          : defaultsOf(quote, requestId, today, items)
      }
      fields={[
        {
          name: "supplierId",
          label: t("supplier"),
          kind: "search",
          hint: t("supplierHint"),
          options: suppliers,
        },
        { name: "sellerName", label: t("sellerName"), hint: t("sellerHint") },
        { name: "link", label: t("link") },
        {
          name: "supply",
          label: t("supply"),
          kind: "select",
          required: true,
          options: [
            { value: "import", label: t("supplies.import") },
            { value: "domestic", label: t("supplies.domestic") },
          ],
        },
        {
          name: "vatMode",
          label: t("vatMode"),
          kind: "select",
          when: domestic,
          options: VAT_MODES.map((m) => ({ value: m, label: t(`vatModes.${m}`) })),
        },
        {
          name: "currency",
          label: t("currency"),
          kind: "select",
          required: true,
          options: sortByLabel(CURRENCIES.map((c) => ({ value: c, label: c }))),
        },
        ...rateFields,
        {
          name: "fxDate",
          label: t("fxDate"),
          kind: "date",
          maxDate: today,
          required: true,
          when: foreign,
        },
        lines(true),
        lines(false),
        {
          name: "toBorder",
          label: t("parts.toBorder"),
          hint: t("inQuoteCurrency"),
          when: imported,
        },
        {
          name: "insurance",
          label: t("parts.insurance"),
          hint: t("inQuoteCurrency"),
          when: imported,
        },
        {
          name: "brokerBani",
          label: t("parts.broker"),
          kind: "money",
          hint: unknown,
          when: imported,
        },
        { name: "bankBani", label: t("parts.bank"), kind: "money", hint: unknown, when: imported },
        { name: "inlandBani", label: t("parts.inland"), kind: "money", hint: unknown },
        { name: "deliveryDays", label: t("deliveryDays"), kind: "int" },
        { name: "validUntil", label: t("validUntil"), kind: "date" },
        { name: "note", label: t("note"), kind: "textarea" },
      ]}
      action={action}
      idempotent={!quote}
      success={quote ? t("saved") : t("added")}
    />
  );
}
