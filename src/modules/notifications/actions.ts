"use server";

import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { z } from "zod";

import {
  listMyNotifications,
  markNotificationsRead,
  markNotificationsReadSchema,
} from "./service/inbox";
import {
  removePushDevice,
  removePushDeviceSchema,
  savePushDevice,
  savePushDeviceSchema,
  sendTestPush,
  syncPushDevice,
  syncPushDeviceSchema,
  testPushSchema,
} from "./service/push-devices";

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

const PROFILE = ["/[locale]/profile"];

/** "Turn On" in this browser (ADR-119): keeps where its pushes go. */
export async function savePushDeviceAction(raw: unknown) {
  return runAction(raw, savePushDeviceSchema, (ctx, i) => savePushDevice(getDb(), ctx, i), {
    name: "notifications.savePushDevice",
    revalidate: PROFILE,
  });
}

/** A visit from a browser with pushes on; null means they are off for it now. */
export async function syncPushDeviceAction(raw: unknown) {
  return runAction(raw, syncPushDeviceSchema, (ctx, i) => syncPushDevice(getDb(), ctx, i), {
    name: "notifications.syncPushDevice",
  });
}

export async function removePushDeviceAction(raw: unknown) {
  return runAction(raw, removePushDeviceSchema, (ctx, i) => removePushDevice(getDb(), ctx, i), {
    name: "notifications.removePushDevice",
    revalidate: PROFILE,
  });
}

export async function sendTestPushAction(raw: unknown) {
  return runAction(raw, testPushSchema, (ctx, i) => sendTestPush(getDb(), ctx, i), {
    name: "notifications.sendTestPush",
  });
}
