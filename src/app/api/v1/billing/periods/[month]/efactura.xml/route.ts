import { exportInvoicesXml } from "@/modules/billing";
import { apiRoute } from "@/modules/identity";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { NotFound } from "@/platform/problem";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/billing/periods/{month}/efactura.xml (billing.export): the
 * month's approved invoices that are not going through the API, as one
 * e-Factura import file (ADR-054). Read only: marking them exported is a
 * separate action once the accountant has uploaded the file.
 */
export function GET(
  request: Request,
  { params }: { params: Promise<{ month: string }> },
): Promise<Response> {
  return apiRoute(
    request,
    async (_req: Request, ctx: ActorContext) => {
      const { month } = await params;
      const { xml } = await exportInvoicesXml(getDb(), ctx, { month });
      if (!xml) throw new NotFound();
      return new Response(xml, {
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Content-Disposition": `attachment; filename="efactura-${month}.xml"`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
    "billing.efacturaExport",
  );
}
