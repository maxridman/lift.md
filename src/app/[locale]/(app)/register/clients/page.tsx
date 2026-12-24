import { listClientTable } from "@/modules/register";
import { ClientsScreen } from "@/modules/register/ui/clients-screen";
import { clientSortSpec, clientTableDef, sortAndPage } from "@/modules/register/ui/table-defs";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { parseTableState } from "@/ui";

import { registerReader, toSearchParams } from "../_lib";
import { companyForClientFormAction, searchCompaniesForClientAction } from "./actions";

export const dynamic = "force-dynamic";

/**
 * Register: clients (register.read) in tabs All, Maintenance, Installation
 * (derived from contract kinds); every column sorts. New Client searches the
 * state register (companydir.read).
 */
export default async function ClientsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await registerReader((await params).locale);
  const state = parseTableState(toSearchParams(await searchParams), clientTableDef);
  const agreement = state.filters.agreement;
  const { rows, truncated } = await listClientTable(getDb(), actor, {
    q: state.q,
    archived: state.filters.archived === true,
    agreement: agreement === "maintenance" || agreement === "installation" ? agreement : undefined,
    paperwork:
      state.filters.paperwork === "no_file" || state.filters.paperwork === "not_in_acts"
        ? state.filters.paperwork
        : undefined,
  });
  const page = sortAndPage(rows, state, clientSortSpec);
  // The state-register search (ADR-062) only for those who may search it.
  const companyLookup = can(actor, "companydir.read")
    ? { search: searchCompaniesForClientAction, details: companyForClientFormAction }
    : undefined;
  return <ClientsScreen page={page} truncated={truncated} companyLookup={companyLookup} />;
}
