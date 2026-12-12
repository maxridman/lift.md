import { canSeeFees, listElevators } from "@/modules/register";
import { ElevatorsScreen } from "@/modules/register/ui/elevators-screen";
import { elevatorTableDef } from "@/modules/register/ui/table-defs";
import { getDb } from "@/platform/db";
import { parseTableState } from "@/ui";

import { firstPageOnBadCursor, registerReader, toSearchParams } from "../_lib";

export const dynamic = "force-dynamic";

/** Register: elevators, keyset-paged by internal code (register.read; fees need billing.read or register.fee.write). */
export default async function ElevatorsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await registerReader((await params).locale);
  const state = parseTableState(toSearchParams(await searchParams), elevatorTableDef);
  const status = state.filters.status;
  const page = await firstPageOnBadCursor(
    (cursor) =>
      listElevators(getDb(), actor, {
        q: state.q,
        status: status === "active" || status === "decommissioned" ? status : undefined,
        cursor,
        limit: state.pageSize,
      }),
    state.cursor,
  );
  return (
    <ElevatorsScreen
      page={{
        nextCursor: page.nextCursor,
        items: page.items.map((e) => ({ ...e, status: e.status as "active" | "decommissioned" })),
      }}
      feesVisible={canSeeFees(actor)}
    />
  );
}
