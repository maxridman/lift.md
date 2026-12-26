import { z } from "zod";

import { parseRateE6 } from "@/platform/money";

import { FOREIGN_CURRENCIES } from "./engine/currencies";

/** More than 10,000 lei for one unit is a typing mistake. */
const MAX_RATE_E6 = 10_000_000_000n;

const isoDate = z.iso.date();

const rateSchema = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z
    .string()
    .trim()
    .transform((v) => v.replace(",", "."))
    .refine((v) => {
      const e6 = parseRateE6(v);
      return e6 !== null && e6 <= MAX_RATE_E6;
    }, "errors.fxRate")
    .nullish()
    .transform((v) => v ?? null),
);

/** Our bank's rates of one day; a currency left empty is skipped. */
export const setBankRatesSchema = z
  .object({
    day: isoDate,
    rates: z
      .array(z.object({ currency: z.enum(FOREIGN_CURRENCIES), buy: rateSchema, sell: rateSchema }))
      .min(1)
      .max(FOREIGN_CURRENCIES.length),
  })
  .superRefine(({ rates }, ctx) => {
    const issue = (i: number, field: "buy" | "sell", message: string) =>
      ctx.addIssue({ code: "custom", path: ["rates", i, field], message });
    if (rates.every((r) => !r.buy && !r.sell)) issue(0, "buy", "errors.required");
    rates.forEach(({ buy, sell }, i) => {
      if (buy && !sell) issue(i, "sell", "errors.required");
      if (sell && !buy) issue(i, "buy", "errors.required");
      if (buy && sell && parseRateE6(buy)! > parseRateE6(sell)!) {
        issue(i, "sell", "errors.sellBelowBuy");
      }
    });
    if (new Set(rates.map((r) => r.currency)).size !== rates.length) {
      issue(0, "buy", "errors.duplicateCurrency");
    }
  });
