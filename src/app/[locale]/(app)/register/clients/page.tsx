import { listClients } from "@/modules/register";
import { clientTableDef } from "@/modules/register/ui/table-defs";
import { ClientsScreen } from "@/modules/register/ui/clients-screen";
import { getDb } from "@/platform/db";
import { parseTableState } from "@/ui";

import { firstPageOnBadCursor, registerReader, toSearchParams } from "../_lib";

export const dynamic = "force-dynamic";

/** Register: clients, keyset-paged by name (register.read). */
export default async function ClientsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await registerReader((await params).locale);
  const state = parseTableState(toSearchParams(await searchParams), clientTableDef);
  const page = await firstPageOnBadCursor(
    (cursor) =>
      listClients(getDb(), actor, {
        q: state.q,
        archived: state.filters.archived === true,
        cursor,
        limit: state.pageSize,
      }),
    state.cursor,
  );
  return <ClientsScreen page={page} />;
}
