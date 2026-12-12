import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { importBatchStatus } from "../handlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/imports/{id}: status and counts of an import (register.import). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return apiRoute(request, importBatchStatus(getDb(), id), "register.importStatus");
}
