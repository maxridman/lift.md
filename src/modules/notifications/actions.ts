"use server";

import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { markNotificationsRead, markNotificationsReadSchema } from "./service/inbox";

/** The bell's "mark all as read" (the user's own rows only). */
export async function markNotificationsReadAction(raw: unknown) {
  return runAction(
    raw,
    markNotificationsReadSchema,
    (ctx, i) => markNotificationsRead(getDb(), ctx, i),
    { name: "notifications.markRead", revalidate: ["/[locale]"] },
  );
}
