import type { NextRequest } from "next/server";

import { z } from "zod";

import { appStorage } from "@/composition";
import { downloadFromLink, linkCookieName } from "@/modules/files";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

import { goTo, linkPage, linkRoute, pickLocale } from "../../../shared";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/public/links/{token}/files/{id}: one file of an open external
 * link (ADR-111), as a redirect to a storage address good for five minutes.
 * Anything else goes back to the link's page, which says why.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string; id: string }> },
): Promise<Response> {
  const { token, id } = await params;
  const locale = pickLocale(request.nextUrl.searchParams.get("l"));
  return linkRoute(
    request,
    async () => {
      const entryId = z.uuid().safeParse(id).data;
      if (!entryId) return goTo(linkPage(locale, token, "file"));
      const result = await downloadFromLink(
        getDb(),
        appStorage(),
        { token, entryId, cookie: request.cookies.get(linkCookieName(token))?.value },
        // Production has the malware scanner; the demo server runs without it (ADR-063).
        { requireClean: serverEnv().APP_ENV === "production" },
      );
      if (result.status === "ok") return goTo(result.url);
      return goTo(linkPage(locale, token, result.status === "file" ? "file" : undefined));
    },
    () => linkPage(locale, token, "failed"),
  );
}

/** A mail scanner or a preview asking about the address is not a download. */
export function HEAD(): Response {
  return new Response(null, { status: 405, headers: { Allow: "GET" } });
}
