import { type ActorContext, authorize } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";

import { selectClientPage, selectElevatorPage } from "../db/register";
import { type Deps, nowOf } from "./common";

export interface RegisterHit {
  kind: "client" | "elevator";
  id: string;
  label: string;
  hint: string;
}

/**
 * The shell's global search over real records (register.read): up to five
 * clients (name, short name or IDNO) and five elevators (code, address,
 * client, serial number). Fewer than two characters find nothing.
 */
export async function searchRegister(
  db: Db,
  ctx: ActorContext,
  input: { q: string },
  deps: Deps = {},
): Promise<RegisterHit[]> {
  authorize(ctx, "register.read");
  const q = input.q.trim().slice(0, 200);
  if (q.length < 2) return [];
  const [clients, elevators] = await Promise.all([
    selectClientPage(db, { q, archived: false, after: null, limit: 5 }),
    selectElevatorPage(db, { q, day: todayInChisinau(nowOf(deps)), after: null, limit: 5 }),
  ]);
  return [
    ...clients.map((c) => ({
      kind: "client" as const,
      id: c.id,
      label: c.legalName,
      hint: c.idno ?? "",
    })),
    ...elevators.map((e) => ({
      kind: "elevator" as const,
      id: e.id,
      label: `${e.internalCode} · ${e.addressLine}${e.entrance ? `, ${e.entrance}` : ""}`,
      hint: e.clientName,
    })),
  ];
}
