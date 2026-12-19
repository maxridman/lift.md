"use server";

import { z } from "zod";

import { appSecretBox } from "@/composition";
import {
  confirmPhoneCheck,
  phoneCheckCodeSchema,
  runAction,
  sendPhoneCheck,
  switchToEmailCodes,
} from "@/modules/identity";
import { saveMyNoticeSettings, saveNoticeSettingsSchema } from "@/modules/notifications";
import { getDb } from "@/platform/db";

/** The signed-in user's own sign-in code channel (Phase 5, ADR-069). */
const PROFILE = { revalidate: ["/[locale]/profile"] } as const;
const noInput = z.strictObject({});

export async function sendPhoneCheckAction(raw: unknown) {
  return runAction(raw, noInput, (ctx) => sendPhoneCheck(getDb(), ctx, { box: appSecretBox() }), {
    ...PROFILE,
    name: "identity.sendPhoneCheck",
  });
}

export async function confirmPhoneCheckAction(raw: unknown) {
  return runAction(raw, phoneCheckCodeSchema, (ctx, i) => confirmPhoneCheck(getDb(), ctx, i), {
    ...PROFILE,
    name: "identity.confirmPhoneCheck",
  });
}

export async function switchToEmailCodesAction(raw: unknown) {
  return runAction(raw, noInput, (ctx) => switchToEmailCodes(getDb(), ctx), {
    ...PROFILE,
    name: "identity.switchToEmailCodes",
  });
}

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
