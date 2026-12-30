import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { locales, routing } from "@/i18n/routing";
import { currentActor } from "@/modules/identity";
import { openMyNotice } from "@/modules/notifications";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";
import { newId } from "@/platform/ids";
import { DomainError } from "@/platform/problem";

export const dynamic = "force-dynamic";

/**
 * Where a tapped push notification lands (ADR-119): marks the reader's own
 * notice read and goes on to its page. Without a session it goes through the
 * sign-in page and comes back; a notice that isn't there opens the list.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ locale: string; notificationId: string }> },
): Promise<Response> {
  const { locale: asked, notificationId } = await params;
  const locale = (locales as readonly string[]).includes(asked) ? asked : routing.defaultLocale;
  const go = (path: string) => {
    // The app's public origin, not the internal host the proxy forwarded to.
    const response = NextResponse.redirect(
      new URL(`/${locale}${path}`, serverEnv().APP_URL ?? request.url),
      302,
    );
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
  if (!z.uuid().safeParse(notificationId).success) return go("/notifications");
  const actor = await currentActor(request.headers, newId());
  if (!actor || actor.kind !== "user") {
    const next = `/${locale}/notifications/open/${notificationId}`;
    return go(`/login?next=${encodeURIComponent(next)}`);
  }
  try {
    return go((await openMyNotice(getDb(), actor, notificationId)).href);
  } catch (error) {
    if (error instanceof DomainError) return go("/notifications");
    throw error;
  }
}
