"use server";

import { saveAssistantBudget, saveBudgetSchema } from "@/modules/assistant";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

export async function saveAssistantBudgetAction(raw: unknown) {
  return runAction(
    raw,
    saveBudgetSchema,
    (ctx, input) => saveAssistantBudget(getDb(), ctx, input).then(() => null),
    { revalidate: ["/[locale]/admin/assistant"], name: "assistant.saveBudget" },
  );
}
