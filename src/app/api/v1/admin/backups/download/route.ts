import { appBackupArchive } from "@/composition";
import { backupDownloadUrl } from "@/modules/backups";
import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";
import { Forbidden } from "@/platform/problem";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/admin/backups/download?key=: audits the download, tells every
 * Global Admin, then 302 to a 5-minute link to the sealed dump (ADR-096).
 * A GET that writes an audit row, so it only answers a click inside the CRM:
 * a link on another site (`Sec-Fetch-Site: cross-site` or `same-site`) is refused.
 */
export async function GET(request: Request): Promise<Response> {
  return apiRoute(
    request,
    async (req, ctx) => {
      const site = req.headers.get("sec-fetch-site");
      if (site && site !== "same-origin" && site !== "none") throw new Forbidden();
      const key = new URL(req.url).searchParams.get("key");
      const url = await backupDownloadUrl(getDb(), ctx, appBackupArchive(), { key });
      return new Response(null, {
        status: 302,
        headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
      });
    },
    "admin.backups.download",
  );
}
