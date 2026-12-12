import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

import { finishUpload } from "../../handlers";

export const dynamic = "force-dynamic";

/** POST /api/v1/uploads/{id}/complete: the PUT finished; queue the check. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return apiRoute(
    request,
    finishUpload(getDb(), id, serverEnv().APP_URL),
    "documents.completeUpload",
  );
}
