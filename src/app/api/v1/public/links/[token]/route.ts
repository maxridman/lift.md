import { linkCookieName, openLink } from "@/modules/files";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

import { goTo, linkPage, linkRoute, pickLocale, visitorIp } from "../shared";

export const dynamic = "force-dynamic";

/** The form is a password and a language: anything bigger isn't it. */
const MAX_BODY = 4096;

/**
 * POST /api/v1/public/links/{token}: the password of an external link
 * (ADR-111). A plain form, so it works without scripts. Always answers with
 * the link's page; the right password also sets that link's own cookie.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  let locale = pickLocale(null);
  return linkRoute(
    request,
    async () => {
      // Another site's page can't make its visitors guess.
      if (request.headers.get("sec-fetch-site") === "cross-site") {
        return new Response(null, { status: 403 });
      }
      const type = request.headers.get("content-type") ?? "";
      if (!type.startsWith("application/x-www-form-urlencoded")) {
        return new Response(null, { status: 415 });
      }
      const body = await readBody(request);
      if (body === null) return new Response(null, { status: 413 });
      const form = new URLSearchParams(body);
      locale = pickLocale(form.get("locale"));
      const result = await openLink(getDb(), {
        token,
        password: form.get("password") ?? "",
        ip: visitorIp(request),
      });
      if (result.status === "wrong" || result.status === "wait") {
        return goTo(linkPage(locale, token, result.status));
      }
      if (result.status === "gone") return goTo(linkPage(locale, token));
      const secure = serverEnv().APP_URL?.startsWith("https:") ? "; Secure" : "";
      return goTo(linkPage(locale, token), {
        "Set-Cookie": `${linkCookieName(token)}=${result.cookie}; Path=/; HttpOnly; SameSite=Strict; Expires=${result.until.toUTCString()}${secure}`,
      });
    },
    () => linkPage(locale, token, "failed"),
  );
}

/** The body as text, or null as soon as it is longer than the form can be. */
async function readBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}
