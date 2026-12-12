import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { importBatchRows } from "../../handlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/imports/{id}/rows?only=errors|all&cursor&limit (register.import). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return apiRoute(request, importBatchRows(getDb(), id), "register.importRows");
}
