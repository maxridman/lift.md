"use server";

import { appSecretBox } from "@/composition";
import { runAction } from "@/modules/identity";
import { saveSmsSettings, smsSettingsSchema } from "@/modules/notifications";
import { getDb } from "@/platform/db";

export async function saveSmsSettingsAction(raw: unknown) {
  return runAction(
    raw,
    smsSettingsSchema,
    (ctx, i) => saveSmsSettings(getDb(), ctx, i, { box: appSecretBox() }),
    { revalidate: ["/[locale]/admin/sms"], name: "notifications.saveSmsSettings" },
  );
}
