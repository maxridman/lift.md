"use server";

import {
  approveStatements,
  approveStatementsSchema,
  closePeriod,
  closePeriodSchema,
  companyProfileSchema,
  createCorrection,
  createCorrectionSchema,
  createVatRule,
  createVatRuleSchema,
  generatePeriod,
  generatePeriodSchema,
  reopenPeriod,
  reopenPeriodSchema,
  saveCompanyProfile,
} from "@/modules/billing";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

/**
 * Billing screens' actions (M2 phases 7 and 8). The services authorize,
 * validate, lock and audit. Generation runs in the request: one
 * transaction, well under a second for 214 contracts; the worker job is for
 * automation. Generating twice is harmless (an unchanged hash writes
 * nothing). Approval assigns numbers, so it carries an idempotency key: a
 * double submit replays the first result instead of approving twice.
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

export async function approveStatementsAction(raw: unknown) {
  return runAction(
    raw,
    approveStatementsSchema,
    (ctx, i, tx) => approveStatements(tx ?? getDb(), ctx, i),
    { ...BILLING, name: "billing.approveStatements", idempotency: { scope: "billing.approve" } },
  );
}

export async function createVatRuleAction(raw: unknown) {
  return runAction(raw, createVatRuleSchema, (ctx, i, tx) => createVatRule(tx ?? getDb(), ctx, i), {
    ...BILLING,
    name: "billing.createVatRule",
  });
}

export async function saveCompanyProfileAction(raw: unknown) {
  return runAction(
    raw,
    companyProfileSchema,
    (ctx, i, tx) => saveCompanyProfile(tx ?? getDb(), ctx, i),
    { ...BILLING, name: "billing.saveCompanyProfile" },
  );
}

/** Closing again answers `already_closed`, so no idempotency key is needed. */
export async function closePeriodAction(raw: unknown) {
  return runAction(raw, closePeriodSchema, (ctx, i, tx) => closePeriod(tx ?? getDb(), ctx, i), {
    ...BILLING,
    name: "billing.closePeriod",
  });
}

export async function reopenPeriodAction(raw: unknown) {
  return runAction(raw, reopenPeriodSchema, (ctx, i, tx) => reopenPeriod(tx ?? getDb(), ctx, i), {
    ...BILLING,
    name: "billing.reopenPeriod",
  });
}

/** A second click finds the draft and answers `draft_exists`. */
export async function createCorrectionAction(raw: unknown) {
  return runAction(
    raw,
    createCorrectionSchema,
    (ctx, i, tx) => createCorrection(tx ?? getDb(), ctx, i),
    { ...BILLING, name: "billing.createCorrection" },
  );
}
