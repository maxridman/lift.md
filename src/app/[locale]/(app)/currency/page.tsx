import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { currentRates, rateHistory } from "@/modules/currency";
import { RatesScreen } from "@/modules/currency/ui/rates-screen";
import { currentActor } from "@/modules/identity";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { setBankRatesAction } from "./actions";

export const dynamic = "force-dynamic";

/** Overview > Exchange Rates (currency.read; typing our bank's rates needs currency.manage). */
export default async function CurrencyPage() {
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "currency.read")) notFound();
  const db = getDb();
  const [rates, history] = await Promise.all([currentRates(db, actor), rateHistory(db, actor)]);
  return (
    <RatesScreen
      rates={rates}
      history={history}
      canSet={can(actor, "currency.manage")}
      setAction={setBankRatesAction}
    />
  );
}
