"use server";

import { saveAssistantBudget, saveBudgetSchema } from "@/modules/assistant";
import { runAction } from "@/modules/identity";
import {
  savePersonFormat,
  savePersonSchema,
  saveSecretarySettings,
  saveSettingsSchema,
} from "@/modules/secretary";
import { getDb } from "@/platform/db";

const revalidate = ["/[locale]/admin/secretary"];

export async function saveSecretarySettingsAction(raw: unknown) {
  return runAction(
    raw,
    saveSettingsSchema,
    (ctx, input) => saveSecretarySettings(getDb(), ctx, input).then(() => null),
    { revalidate, name: "secretary.saveSettings" },
  );
}

export async function savePersonFormatAction(raw: unknown) {
  return runAction(
    raw,
    savePersonSchema,
    (ctx, input) => savePersonFormat(getDb(), ctx, input).then(() => null),
    { revalidate, name: "secretary.savePerson" },
  );
}

/** The secretary's own monthly budget; the service asks for secretary.manage for this line. */
export async function saveSecretaryBudgetAction(raw: unknown) {
  return runAction(
    raw,
    saveBudgetSchema,
    (ctx, input) => saveAssistantBudget(getDb(), ctx, input).then(() => null),
    { revalidate, name: "secretary.saveBudget" },
  );
}
