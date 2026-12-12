import { listClients, listElevators } from "@/modules/register";
import type { ActorContext } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { searchParamsObject } from "@/platform/http/api";

import { listParams } from "./list-params";

/*
 * The register list endpoints (docs/API.md section 2), separate from the
 * route files so the integration tests run them against a real database
 * with a stubbed session. The services authorize and validate.
 */
export function clientsList(db: Db) {
  return (request: Request, ctx: ActorContext) => {
    const p = searchParamsObject(request);
    return listClients(db, ctx, { ...listParams(p), archived: p.archived === "true" });
  };
}

export function elevatorsList(db: Db) {
  return (request: Request, ctx: ActorContext) => {
    const p = searchParamsObject(request);
    return listElevators(db, ctx, {
      ...listParams(p),
      clientId: p.clientId,
      buildingId: p.buildingId,
      // Narrowed by listElevatorsSchema (422 for anything else).
      status: p.status as never,
    });
  };
}
