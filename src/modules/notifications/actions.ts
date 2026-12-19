"use server";

import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { z } from "zod";

import {
  listMyNotifications,
  markNotificationsRead,
  markNotificationsReadSchema,
} from "./service/inbox";

/** The bell's "mark all as read" (the user's own rows only). */
export async function markNotificationsReadAction(raw: unknown) {
  return runAction(
    raw,
    markNotificationsReadSchema,
    (ctx, i) => markNotificationsRead(getDb(), ctx, i),
    { name: "notifications.markRead", revalidate: ["/[locale]"] },
  );
}

/**
 * The bell's rows again (Max 2026-12-19): the app layout renders them once, and
 * moving between pages keeps the layout, so the bell asks every minute and when
 * the tab comes back into view.
 */
export async function listMyNotificationsAction(raw: unknown) {
  return runAction(
    raw,
    z.strictObject({}),
    (ctx) => listMyNotifications(getDb(), ctx, { limit: 20, unreadOnly: true }),
    {
      name: "notifications.listMine",
    },
  );
}
