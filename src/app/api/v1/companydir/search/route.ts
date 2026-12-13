import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { companySearch } from "../../companydir-search";

export const dynamic = "force-dynamic";

/** GET /api/v1/companydir/search?q&limit (companydir.read; docs/API.md section 2, ADR-062). */
export function GET(request: Request): Promise<Response> {
  return apiRoute(request, companySearch(getDb()), "companydir.searchCompanies");
}
