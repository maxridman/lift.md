"use client";

import { useTranslations } from "next-intl";

import type { ActionResult } from "@/platform/action";
import { formatAmount, formatPercentBp } from "@/platform/money";
import { type FieldSpec, SchemaFormDrawer, sortByLabel } from "@/ui";

import { CONDITIONS, CURRENCIES, ORIGINS, VAT_MODES } from "../engine/landed-cost";
import { createQuoteSchema, updateQuoteSchema } from "../schemas";
import type { QuoteView } from "../service/quotes";
import { trimZeros } from "./view";

/** An item of the request, as a quote prices it. */
export interface QuoteItem {
  id: string;
  name: string;
  quantity: string;
  unit: string;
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
    fxRate: trimZeros(quote.fxRate),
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
  quote,
  action,
}: {
  onOpenChange: (open: boolean) => void;
  requestId: string;
  today: string;
  items: readonly QuoteItem[];
  suppliers: { value: string; label: string }[];
  quote: QuoteView | null;
  action: (values: unknown) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("procurement.quotes");
  const imported = (v: Record<string, unknown>) => v.supply === "import";
  const domestic = (v: Record<string, unknown>) => !imported(v);
  const foreign = (v: Record<string, unknown>) => v.currency !== "MDL";
  const unknown = t("emptyUnknown");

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
      defaults={defaultsOf(quote, requestId, today, items)}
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
        {
          name: "fxRate",
          label: t("fxRate"),
          hint: t("fxHint"),
          required: true,
          when: foreign,
        },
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
