import { assistantApiRoute } from "@/modules/identity";
import { getPartSearch } from "@/modules/procurement";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

/** GET /api/v1/procurement/part-searches/{id}: a web search for a part; the window asks until it is finished (ADR-108). */
export function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  return assistantApiRoute(
    request,
    async (_req, ctx) => getPartSearch(getDb(), ctx, { id: (await props.params).id }),
    "procurement.getPartSearch",
  );
}
