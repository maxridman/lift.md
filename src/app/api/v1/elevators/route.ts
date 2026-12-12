import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { elevatorsList } from "../register-lists";

export const dynamic = "force-dynamic";

/** GET /api/v1/elevators?q&clientId&buildingId&status&cursor&limit (register.read). */
export function GET(request: Request): Promise<Response> {
  return apiRoute(request, elevatorsList(getDb()), "register.listElevators");
}
