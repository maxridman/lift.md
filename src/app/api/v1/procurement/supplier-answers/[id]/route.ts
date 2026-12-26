import { assistantApiRoute } from "@/modules/identity";
import { getSupplierAnswer } from "@/modules/procurement";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

/** GET /api/v1/procurement/supplier-answers/{id}: a pasted answer being read; the window asks until it is finished (ADR-109). */
export function GET(request: Request, props: { params: Promise<{ id: string }> }) {
  return assistantApiRoute(
    request,
    async (_req, ctx) => getSupplierAnswer(getDb(), ctx, { id: (await props.params).id }),
    "procurement.getSupplierAnswer",
  );
}
