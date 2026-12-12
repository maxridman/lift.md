import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { clientsList } from "../register-lists";

export const dynamic = "force-dynamic";

/** GET /api/v1/clients?q&archived&cursor&limit (register.read; docs/API.md section 2). */
export function GET(request: Request): Promise<Response> {
  return apiRoute(request, clientsList(getDb()), "register.listClients");
}
