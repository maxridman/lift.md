import { appStorage } from "@/composition";
import { monthStatementPdfs } from "@/modules/billing";
import { apiRoute } from "@/modules/identity";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { NotFound } from "@/platform/problem";
import { zipStream } from "@/platform/zip";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/billing/periods/{month}/statements.zip (billing.read): every
 * statement PDF of the month (the live version of each) in one archive,
 * streamed one file at a time. 404 when the month has no PDF yet.
 */
export function GET(
  request: Request,
  { params }: { params: Promise<{ month: string }> },
): Promise<Response> {
  return apiRoute(
    request,
    async (_req: Request, ctx: ActorContext) => {
      const { month } = await params;
      const { count, files } = await monthStatementPdfs(
        getDb(),
        ctx,
        { storage: appStorage() },
        {
          month,
        },
      );
      if (count === 0) throw new NotFound();
      return new Response(zipStream(files), {
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="statements-${month}.zip"`,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    },
    "billing.statementsZip",
  );
}
