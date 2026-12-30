import { canSeeFees, listElevatorTable } from "@/modules/register";
import { ElevatorsScreen } from "@/modules/register/ui/elevators-screen";
import { elevatorSortSpec, elevatorTableDef, sortAndPage } from "@/modules/register/ui/table-defs";
import { listUpsDue } from "@/modules/servicing";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { parseTableState } from "@/ui";

import { registerReader, toSearchParams } from "../_lib";

export const dynamic = "force-dynamic";

const pick = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined =>
  allowed.includes(value as T) ? (value as T) : undefined;

/**
 * Register: elevators (register.read; fees need billing.read or
 * register.fee.write). Search and filters run in SQL; every column sorts,
 * so the matching rows are sorted and paged here.
 */
export default async function ElevatorsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await registerReader((await params).locale);
  const state = parseTableState(toSearchParams(await searchParams), elevatorTableDef);
  const upsDueVisible = can(actor, "servicing.read");
  // "Discharge due" is servicing's to work out (ADR-118); the register lists those lifts.
  const upsDue =
    upsDueVisible && state.filters.ups === "due" ? await listUpsDue(getDb(), actor) : null;
  const { rows, truncated } = await listElevatorTable(getDb(), actor, {
    q: state.q,
    status: pick(state.filters.status, ["active", "decommissioned"] as const),
    agreement: pick(state.filters.agreement, ["maintenance", "installation"] as const),
    equipment: pick(state.filters.equipment, [
      "elevator",
      "travelator",
      "escalator",
      "other",
    ] as const),
    paperwork: pick(state.filters.paperwork, ["no_file", "not_in_acts"] as const),
    dispatcher: pick(state.filters.dispatcher, [
      "gsm",
      "phone_cable",
      "yes",
      "no",
      "unknown",
    ] as const),
    ups: pick(state.filters.ups, ["yes", "no", "unknown"] as const),
    ...(upsDue ? { ids: upsDue.map((d) => d.elevatorId) } : {}),
  });
  const page = sortAndPage(rows, state, elevatorSortSpec);
  return (
    <ElevatorsScreen
      page={{
        nextCursor: page.nextCursor,
        items: page.items.map((e) => ({ ...e, status: e.status as "active" | "decommissioned" })),
      }}
      feesVisible={canSeeFees(actor)}
      truncated={truncated}
      upsDueVisible={upsDueVisible}
    />
  );
}
