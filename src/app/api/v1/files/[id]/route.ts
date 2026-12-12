import { appStorage, fileAccess } from "@/composition";
import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { downloadFile } from "../../uploads/handlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/files/{id}: 302 to a 10-minute URL of a verified file (owning module's read permission). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return apiRoute(
    request,
    downloadFile(getDb(), appStorage(), fileAccess, id),
    "documents.download",
  );
}
