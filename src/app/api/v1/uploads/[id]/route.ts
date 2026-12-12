import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { uploadStatus } from "../handlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/uploads/{id}?purpose=: the uploader's file and its check status. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return apiRoute(request, uploadStatus(getDb(), id), "documents.getUpload");
}
