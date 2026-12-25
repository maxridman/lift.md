import { appStorage } from "@/composition";
import { apiRoute } from "@/modules/identity";
import { attachmentDownload } from "@/modules/mail";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/mail/attachments/{id}: 302 to a 10-minute URL of an email
 * attachment already fetched and scanned (ADR-065); `?view=1` opens a PDF in
 * place. Mail files are not in the generic `/api/v1/files/{id}` access map,
 * so the mailbox rule (owner or member, else 404) always runs here.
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
      const { url } = await attachmentDownload(
        getDb(),
        ctx,
        appStorage(),
        { attachmentId: id },
        { preview },
      );
      return new Response(null, {
        status: 302,
        headers: { Location: url, "Referrer-Policy": "no-referrer" },
      });
    },
    "mail.attachment.download",
  );
}
