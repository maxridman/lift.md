"use server";

import {
  createVatRule,
  createVatRuleSchema,
  generatePeriod,
  generatePeriodSchema,
} from "@/modules/billing";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

/**
 * Billing screens' actions (M2 phase 7). The services authorize, validate,
 * lock and audit. Generation runs in the request: one transaction, well
 * under a second for 214 contracts; the worker job is for automation.
 * Generating twice is harmless (an unchanged hash writes nothing).
 */
const BILLING = { revalidate: ["/[locale]/billing"] } as const;

export async function generatePeriodAction(raw: unknown) {
  return runAction(
    raw,
    generatePeriodSchema,
    (ctx, i, tx) => generatePeriod(tx ?? getDb(), ctx, i),
    { ...BILLING, name: "billing.generatePeriod" },
  );
}

export async function createVatRuleAction(raw: unknown) {
  return runAction(raw, createVatRuleSchema, (ctx, i, tx) => createVatRule(tx ?? getDb(), ctx, i), {
    ...BILLING,
    name: "billing.createVatRule",
  });
}
