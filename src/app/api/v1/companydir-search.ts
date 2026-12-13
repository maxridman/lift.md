import { searchCompanies } from "@/modules/companydir";
import type { ActorContext } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { searchParamsObject } from "@/platform/http/api";

/*
 * GET /api/v1/companydir/search (docs/API.md section 2), separate from the
 * route file so the integration tests run it against a real database with a
 * stubbed session. The service authorizes, validates and clamps the limit.
 */
export function companySearch(db: Db) {
  return async (request: Request, ctx: ActorContext) => {
    const p = searchParamsObject(request);
    const items = await searchCompanies(db, ctx, {
      q: p.q ?? "",
      // NaN (e.g. "abc") fails the service's Zod check with a 422.
      limit: p.limit === undefined || p.limit === "" ? undefined : Number(p.limit),
    });
    return { items };
  };
}
