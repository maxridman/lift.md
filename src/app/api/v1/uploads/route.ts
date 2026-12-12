import { appStorage } from "@/composition";
import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

import { startUpload } from "./handlers";

export const dynamic = "force-dynamic";

/** POST /api/v1/uploads: begin a direct upload (the purpose's permission; ADR-022). */
export function POST(request: Request): Promise<Response> {
  return apiRoute(
    request,
    startUpload(getDb(), appStorage(), serverEnv().APP_URL),
    "documents.beginUpload",
  );
}
