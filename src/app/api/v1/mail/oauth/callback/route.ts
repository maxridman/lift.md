import { appMailConnectDeps } from "@/composition";
import { apiRoute } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { oauthCallback } from "../handlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/mail/oauth/callback: Google's redirect after consent (ADR-065). */
export async function GET(request: Request): Promise<Response> {
  return apiRoute(request, oauthCallback(getDb(), appMailConnectDeps()), "mail.oauth.callback");
}
