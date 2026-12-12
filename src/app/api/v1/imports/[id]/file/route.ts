import { appStorage } from "@/composition";
import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { importBatchFile } from "../../handlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/imports/{id}/file: the uploaded workbook, as uploaded (register.import). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return apiRoute(request, importBatchFile(getDb(), appStorage(), id), "register.importFile");
}
