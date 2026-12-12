"use server";

import { z } from "zod";

import { runAction } from "@/modules/identity";

import { loadHistoryPage } from "./page-loader";

const entity = z.string().regex(/^[a-z_]{1,40}$/);
const historyInput = z.object({
  entityType: entity,
  entityId: z.string().min(1).max(64),
  also: z
    .array(z.object({ entityType: entity, entityIds: z.array(z.string().min(1).max(64)).max(500) }))
    .max(4)
    .optional(),
  cursor: z.string().min(1).max(200),
});

/** "Show more" on a history card; `audit.read` is checked by the services. */
export async function loadHistoryAction(raw: unknown) {
  return runAction(raw, historyInput, (ctx, input) => loadHistoryPage(ctx, input), {
    name: "audit.history",
  });
}
