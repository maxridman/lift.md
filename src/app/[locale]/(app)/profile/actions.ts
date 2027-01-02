"use server";

import { z } from "zod";

import { runAction } from "@/modules/identity";
import { saveMyNoticeSettings, saveNoticeSettingsSchema } from "@/modules/notifications";
import { saveMyFormat, saveMyFormatSchema } from "@/modules/secretary";
import { createCalendarLink, stopCalendarLink } from "@/modules/tasks";
import { getDb } from "@/platform/db";

const PROFILE = { revalidate: ["/[locale]/profile"] } as const;
const noInput = z.strictObject({});

/** The signed-in user's own notification settings (ADR-097): no audit row (own preference). */
export async function saveNoticeSettingsAction(raw: unknown) {
  return runAction(
    raw,
    saveNoticeSettingsSchema,
    (ctx, i) => saveMyNoticeSettings(getDb(), ctx, i),
    {
      ...PROFILE,
      name: "notifications.saveMyNoticeSettings",
    },
  );
}

/** The signed-in user's private calendar link (ADR-099): a new one stops the old one. */
export async function createCalendarLinkAction(raw: unknown) {
  return runAction(raw, noInput, (ctx) => createCalendarLink(getDb(), ctx), {
    ...PROFILE,
    name: "tasks.createCalendarLink",
  });
}

export async function stopCalendarLinkAction(raw: unknown) {
  return runAction(raw, noInput, (ctx) => stopCalendarLink(getDb(), ctx), {
    ...PROFILE,
    name: "tasks.stopCalendarLink",
  });
}

/** How the voice secretary speaks with the signed-in user (ADR-123). */
export async function saveMyFormatAction(raw: unknown) {
  return runAction(
    raw,
    saveMyFormatSchema,
    (ctx, input) => saveMyFormat(getDb(), ctx, input).then(() => null),
    { ...PROFILE, name: "secretary.saveMyFormat" },
  );
}
