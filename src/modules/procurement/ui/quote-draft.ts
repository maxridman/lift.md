import type { Currency } from "../engine/landed-cost";
import type { AnswerDraft } from "../engine/supplier-answer";
import type { OfferView } from "../service/part-search";
import { trimZeros } from "./view";

/** An item of the request, as a quote prices it. */
export interface QuoteItem {
  id: string;
  name: string;
  /** The part number; null when none is written. */
  code: string | null;
  quantity: string;
  unit: string;
}

type LineDraft = Partial<
  Record<"unitPrice" | "quantity" | "condition" | "origin" | "tariffCode", string>
>;

/** What fills in a new quote, to be checked and saved by a person (ADR-108, ADR-109). */
export interface QuoteDraft {
  values: Record<string, unknown>;
  /** By the request's item. */
  lines: Readonly<Record<string, LineDraft>>;
}

const ORIGIN_NAMES: readonly (readonly [string, RegExp])[] = [
  ["china", /china|hong ?kong|中国|кита/i],
  ["turkey", /turkey|t[üu]rkiye|turcia|турци/i],
];
const originIn = (country: string | null) =>
  ORIGIN_NAMES.find(([, name]) => country && name.test(country))?.[0] ?? "";
const supplyFor = (currency: Currency | null | undefined) =>
  currency === "MDL" ? "domestic" : "import";
const joined = (parts: readonly (string | false | null)[]) => parts.filter(Boolean).join("\n");

/** From an offer found on the web. Only what the page says: a price that isn't clear stays empty. */
export function draftOfOffer(
  offer: OfferView,
  lineId: string,
  words: { found: string; price: (price: string) => string; minimum: (quantity: string) => string },
): QuoteDraft {
  return {
    values: {
      sellerName: offer.seller ?? offer.site,
      link: offer.url,
      supply: supplyFor(offer.price?.currency),
      currency: offer.price?.currency ?? "USD",
      note: joined([
        words.found,
        offer.priceText && words.price(offer.priceText),
        offer.minQuantity && words.minimum(offer.minQuantity),
      ]),
    },
    lines: {
      [lineId]: {
        unitPrice: offer.price?.amount ?? "",
        condition: offer.condition,
        origin: originIn(offer.country),
      },
    },
  };
}

/** The larger of what is needed and a minimum order whose number is clear. */
function quantityFor(needed: string, minimum: string | null): string {
  const numbers = minimum?.match(/\d+/g) ?? [];
  const least = numbers.length === 1 ? Number(numbers[0]) : 0;
  return least > Number(needed) ? String(least) : needed;
}

/** From a supplier's answer. The note keeps the words, so the person can check each figure. */
export function draftOfAnswer(
  draft: AnswerDraft,
  items: readonly QuoteItem[],
  words: {
    title: string;
    minimum: (quantity: string) => string;
    delivery: (text: string) => string;
    days: (text: string) => string;
    valid: (text: string) => string;
  },
): QuoteDraft {
  const supply = supplyFor(draft.currency);
  const itemOf = new Map(items.map((i) => [i.id, i]));
  return {
    values: {
      sellerName: draft.seller ?? "",
      supply,
      currency: draft.currency ?? "USD",
      ...(supply === "import"
        ? { toBorder: draft.delivery ?? "" }
        : { inlandBani: draft.delivery ? BigInt(draft.delivery.replace(".", "")) : null }),
      deliveryDays: draft.deliveryDays,
      note: joined([
        words.title,
        ...draft.lines.map((l) => {
          const said = [l.priceText, l.minQuantity && words.minimum(l.minQuantity)].filter(Boolean);
          return said.length > 0 && `${itemOf.get(l.requestLineId)?.name}: ${said.join(", ")}`;
        }),
        draft.deliveryText && words.delivery(draft.deliveryText),
        draft.daysText && words.days(draft.daysText),
        draft.validText && words.valid(draft.validText),
      ]).slice(0, 2000),
    },
    lines: Object.fromEntries(
      items.map((item) => {
        const line = draft.lines.find((l) => l.requestLineId === item.id);
        return [
          item.id,
          {
            unitPrice: line?.unitPrice ?? "",
            quantity: quantityFor(trimZeros(item.quantity), line?.minQuantity ?? null),
            condition: line?.condition ?? "unknown",
            // The answer doesn't tell where a part is made, and duty depends on it.
            origin: "",
          },
        ];
      }),
    ),
  };
}
