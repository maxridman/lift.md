import { visitorAddress } from "@/modules/files";
import { serverEnv } from "@/platform/env";
import { clientIp } from "@/platform/http";
import { linkLimiter } from "@/platform/http/rate-limit";
import { logger } from "@/platform/logger";
import { newId } from "@/platform/ids";
import { locales, routing } from "@/i18n/routing";

/** Why the page of a link is shown again: said there in the visitor's language. */
export type LinkNotice = "wrong" | "wait" | "file" | "failed";

const HEADERS = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
};

export const visitorIp = (request: Request): string | undefined =>
  clientIp(request.headers, serverEnv().CLIENT_IP_HEADER);

export const pickLocale = (value: unknown): string =>
  (locales as readonly string[]).includes(String(value)) ? String(value) : routing.defaultLocale;

/** 303, so a sent password form isn't sent again by a refresh. A relative address keeps the public host. */
export function goTo(location: string, headers: Record<string, string> = {}): Response {
  return new Response(null, {
    status: 303,
    headers: { ...HEADERS, ...headers, Location: location },
  });
}

export const linkPage = (locale: string, token: string, notice?: LinkNotice): string =>
  `/${locale}/s/${encodeURIComponent(token)}${notice ? `?e=${notice}` : ""}`;

/**
 * Runs a visitor's request to an external link (ADR-111): there is no
 * session, so the limit is per address. A failure goes back to the page;
 * the log never has the address of the link.
 */
export async function linkRoute(
  request: Request,
  run: () => Promise<Response>,
  failed: () => string,
): Promise<Response> {
  const wait = linkLimiter.take(`link:${visitorAddress(visitorIp(request))}`);
  if (wait > 0) {
    return new Response("Too many requests", {
      status: 429,
      headers: { ...HEADERS, "Retry-After": String(wait) },
    });
  }
  try {
    return await run();
  } catch (error) {
    logger().error({ err: error, requestId: newId() }, "external link request failed");
    return goTo(failed());
  }
}
