import { notFound } from "next/navigation";

import { companyLookup } from "@/composition";
import { browseCompanies } from "@/modules/register";
import { CompanySearchScreen } from "@/modules/register/ui/company-search-screen";
import { companySearchTableDef } from "@/modules/register/ui/table-defs";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { takeSearch } from "@/platform/http/rate-limit";
import { parseTableState } from "@/ui";

import { registerReader, toSearchParams } from "../_lib";

export const dynamic = "force-dynamic";

/**
 * Company Search in the Clients section (ADR-062, Max 2026-12-13): any
 * company in the state register by name or IDNO, with whether it is already
 * our client. register.read and companydir.read; without them it is a 404.
 * Each `?q=` search spends one of the user's searches (30 a minute, shared
 * with the New Client form); over the limit the page says to wait.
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
  const limited = state.q !== "" && takeSearch(actor) > 0;
  const hits =
    state.q && !limited
      ? await browseCompanies(getDb(), actor, { q: state.q }, { companyLookup })
      : [];
  return (
    <CompanySearchScreen
      q={state.q}
      hits={hits}
      limited={limited}
      canAdd={can(actor, "register.client.write")}
    />
  );
}
