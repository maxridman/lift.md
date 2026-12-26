"use server";

import { setBankRates, setBankRatesSchema } from "@/modules/currency";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

/** Our bank's rates of a day (ADR-107); the service authorizes again. */
export async function setBankRatesAction(raw: unknown) {
  return runAction(raw, setBankRatesSchema, (ctx, i) => setBankRates(getDb(), ctx, i), {
    revalidate: ["/[locale]"],
    name: "currency.setBankRates",
  });
}
