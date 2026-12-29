"use server";

import {
  approveActEdits,
  approveActEditsSchema,
  previewActEditsSchema,
  previewSentActEdits,
  returnActEdits,
  returnActEditsSchema,
} from "@/modules/billing";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

/**
 * The Head of Servicing's decisions on edits of acts (ADR-114). Each set has a
 * version and leaves "sent" once decided, so a repeat is refused, not applied
 * twice, and needs no idempotency key.
 */
const DECIDED = {
  revalidate: ["/[locale]/servicing", "/[locale]/billing", "/[locale]/register"],
} as const;

export async function previewSentActEditsAction(raw: unknown) {
  return runAction(raw, previewActEditsSchema, (ctx, i) => previewSentActEdits(getDb(), ctx, i), {
    name: "billing.previewSentActEdits",
  });
}

export async function approveActEditsAction(raw: unknown) {
  return runAction(raw, approveActEditsSchema, (ctx, i) => approveActEdits(getDb(), ctx, i), {
    ...DECIDED,
    name: "billing.approveActEdits",
  });
}

export async function returnActEditsAction(raw: unknown) {
  return runAction(raw, returnActEditsSchema, (ctx, i) => returnActEdits(getDb(), ctx, i), {
    ...DECIDED,
    name: "billing.returnActEdits",
  });
}
