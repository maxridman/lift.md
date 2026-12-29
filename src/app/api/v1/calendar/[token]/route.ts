import { readCalendarFeed } from "@/modules/tasks";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";
import { clientIp } from "@/platform/http";
import { feedLimiter } from "@/platform/http/rate-limit";
import { newId } from "@/platform/ids";
import { logger } from "@/platform/logger";

export const dynamic = "force-dynamic";

const NAME = "lift.md CRM";
const PRIVATE = {
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

/**
 * GET /api/v1/calendar/{token}.ics: a person's private calendar link
 * (ADR-099, Max 2026-12-29 "Private link, one way"). No session: the secret
 * in the address is the credential. Every link that doesn't open gets the
 * same 404, and neither the address nor the secret is logged.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const address = clientIp(request.headers, serverEnv().CLIENT_IP_HEADER) ?? "unknown";
  const wait = feedLimiter.take(`calendar-feed:${address}`);
  if (wait > 0) {
    return new Response("Too many requests", {
      status: 429,
      headers: { ...PRIVATE, "Cache-Control": "no-store", "Retry-After": String(wait) },
    });
  }
  const { token: segment } = await params;
  const token = segment.endsWith(".ics") ? segment.slice(0, -4) : segment;
  try {
    const ics = await readCalendarFeed(getDb(), { token, name: NAME });
    if (ics === null) {
      return new Response("Not found", {
        status: 404,
        headers: { ...PRIVATE, "Cache-Control": "no-store" },
      });
    }
    return new Response(ics, {
      status: 200,
      headers: {
        ...PRIVATE,
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="lift-md.ics"',
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch (error) {
    logger().error({ err: error, requestId: newId() }, "calendar feed failed");
    return new Response("Server error", {
      status: 500,
      headers: { ...PRIVATE, "Cache-Control": "no-store" },
    });
  }
}
