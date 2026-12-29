import { appStorage } from "@/composition";
import { entryDownload } from "@/modules/files";
import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/files/entries/{id}: 302 to a 10-minute URL of a file kept in
 * My Files or Shared Files (ADR-070); `?view=1` opens a PDF in place. Files are not in the generic
 * `/api/v1/files/{id}` access map, so the folder rights always run here.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return apiRoute(
    request,
    async (_request, ctx) => {
      const preview = new URL(request.url).searchParams.get("view") === "1";
      const { url } = await entryDownload(getDb(), ctx, appStorage(), { entryId: id }, { preview });
      return new Response(null, {
        status: 302,
        headers: { Location: url, "Referrer-Policy": "no-referrer" },
      });
    },
    "files.download",
  );
}
