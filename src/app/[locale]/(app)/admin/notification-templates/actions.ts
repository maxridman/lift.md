"use server";

import { runAction } from "@/modules/identity";
import {
  createClientTemplate,
  createClientTemplateSchema,
  updateClientTemplate,
  updateClientTemplateSchema,
} from "@/modules/notifications";
import { getDb } from "@/platform/db";

const REVALIDATE = { revalidate: ["/[locale]/admin/notification-templates"] };

export async function createClientTemplateAction(raw: unknown) {
  return runAction(
    raw,
    createClientTemplateSchema,
    (ctx, i) => createClientTemplate(getDb(), ctx, i),
    { ...REVALIDATE, name: "notifications.createClientTemplate" },
  );
}

export async function updateClientTemplateAction(raw: unknown) {
  return runAction(
    raw,
    updateClientTemplateSchema,
    (ctx, i) => updateClientTemplate(getDb(), ctx, i),
    { ...REVALIDATE, name: "notifications.updateClientTemplate" },
  );
}
