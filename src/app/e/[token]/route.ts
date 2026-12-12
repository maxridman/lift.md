import { type NextRequest, NextResponse } from "next/server";

import { type Locale, locales, routing } from "@/i18n/routing";
import { currentActor } from "@/modules/identity";
import { resolveQrToken } from "@/modules/register";
import { recordQrScan } from "@/modules/servicing";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";
import { newId } from "@/platform/ids";
import { clientIp } from "@/platform/http";
import { qrLimiter } from "@/platform/http/rate-limit";
import { DomainError } from "@/platform/problem";

export const dynamic = "force-dynamic";

/**
 * QR sticker entry, GET /e/{token} (docs/ARCHITECTURE.md section 6). The
 * token is not a credential: without a session the phone goes to the login
 * page and learns nothing about the elevator. A live sticker logs the scan
 * and opens the mobile elevator page; a replaced one says so and logs nothing.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const ip = clientIp(request.headers, serverEnv().CLIENT_IP_HEADER) ?? "unknown";
  const wait = qrLimiter.take(`qr:${ip}`);
  if (wait > 0) {
    return new NextResponse("Too many requests", {
      status: 429,
      headers: { "Retry-After": String(wait), "Cache-Control": "no-store" },
    });
  }
  const { token } = await params;
  const actor = await currentActor(request.headers, newId());
  const locale = pickLocale(request, actor?.kind === "user" ? actor.locale : undefined);
  const go = (path: string) => {
    // The app's public origin, not the internal host the proxy forwarded to.
    const response = NextResponse.redirect(new URL(path, serverEnv().APP_URL ?? request.url), 302);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };

  if (!actor || actor.kind !== "user") {
    const next = /^[a-z2-7]{16}$/.test(token) ? `/e/${token}` : "/";
    return go(`/${locale}/login?next=${encodeURIComponent(next)}`);
  }
  if (!can(actor, "register.read")) return go(`/${locale}/m/scan/forbidden`);
  try {
    const found = await resolveQrToken(getDb(), actor, token);
    if (found.kind === "revoked") return go(`/${locale}/m/scan/replaced`);
    await recordQrScan(getDb(), actor, {
      elevatorId: found.elevatorId,
      tagId: found.tagId,
      userAgent: request.headers.get("user-agent"),
    });
    return go(`/${locale}/m/elevators/${found.elevatorId}`);
  } catch (error) {
    if (error instanceof DomainError) return go(`/${locale}/m/scan/unknown`);
    throw error;
  }
}

function pickLocale(request: NextRequest, own: Locale | undefined): Locale {
  if (own) return own;
  const cookie = request.cookies.get("ui-locale")?.value;
  if (cookie && (locales as readonly string[]).includes(cookie)) return cookie as Locale;
  const accepted = request.headers.get("accept-language")?.toLowerCase() ?? "";
  const match = locales.find((l) => accepted.startsWith(l) || accepted.includes(`,${l}`));
  return match ?? routing.defaultLocale;
}
