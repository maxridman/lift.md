import { notFound } from "next/navigation";

import { companyLookup } from "@/composition";
import { browseCompanies } from "@/modules/register";
import { CompanySearchScreen } from "@/modules/register/ui/company-search-screen";
import { companySearchTableDef } from "@/modules/register/ui/table-defs";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { parseTableState } from "@/ui";

import { registerReader, toSearchParams } from "../_lib";

export const dynamic = "force-dynamic";

/**
 * Company Search in the Clients section (ADR-062, Max 2026-12-13): any
 * company in the state register by name or IDNO, with whether it is already
 * our client. register.read and companydir.read; without them it is a 404.
 */
export default async function CompanySearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await registerReader((await params).locale);
  if (!can(actor, "companydir.read")) notFound();
  const state = parseTableState(toSearchParams(await searchParams), companySearchTableDef);
  const hits = state.q
    ? await browseCompanies(getDb(), actor, { q: state.q }, { companyLookup })
    : [];
  return <CompanySearchScreen q={state.q} hits={hits} />;
}
