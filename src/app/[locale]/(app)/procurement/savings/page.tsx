import { notFound } from "next/navigation";

import { FIRST_SAVINGS_YEAR, getSavings } from "@/modules/procurement";
import { SavingsScreen } from "@/modules/procurement/ui/savings-screen";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";

import { procurementReader } from "../_lib";

export const dynamic = "force-dynamic";

/** Procurement: what choosing quotes saved in a year (procurement.quote.read). */
export default async function SavingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ year?: string }>;
}) {
  const { locale } = await params;
  const actor = await procurementReader(locale);
  if (!can(actor, "procurement.quote.read")) notFound();
  const thisYear = Number(todayInChisinau(new Date()).slice(0, 4));
  const years = Array.from({ length: thisYear - FIRST_SAVINGS_YEAR + 1 }, (_, i) => thisYear - i);
  const asked = Number((await searchParams).year);
  const year = years.includes(asked) ? asked : thisYear;
  const report = await getSavings(getDb(), actor, { year });
  return <SavingsScreen report={report} years={years} />;
}
