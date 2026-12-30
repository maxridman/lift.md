import { z } from "zod";

import { isValidIban, normalizeIban } from "@/platform/iban";

/** Zod schemas for the bank module's inputs (docs/API.md, ADR-057). */

const ibanSchema = z.string().max(40).transform(normalizeIban).refine(isValidIban, "errors.iban");

export const createBankAccountSchema = z.object({
  iban: ibanSchema,
  label: z.string().trim().min(1).max(100),
  bankBic: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{8,11}$/, "errors.bic")
    .optional(),
});

export const archiveBankAccountSchema = z.object({ id: z.uuid() });

/** Matching decisions (M3 phase 6). Billing re-checks the allocation list. */
const reasonSchema = z.string().trim().min(5).max(500);
const allocateSchema = z.union([
  z.literal("oldest"),
  z.literal("none"),
  z
    .array(z.object({ statementId: z.uuid(), amountBani: z.bigint().positive() }))
    .min(1)
    .max(200),
]);

export const runMatchingSchema = z.object({ importId: z.uuid() });
export const suggestionDecisionSchema = z.object({ suggestionId: z.uuid() });
export const matchManuallySchema = z.object({
  transactionId: z.uuid(),
  clientId: z.uuid(),
  allocate: allocateSchema.default("oldest"),
});
export const reverseMatchSchema = z.object({ transactionId: z.uuid(), reason: reasonSchema });
export const assignCategorySchema = z.object({
  transactionId: z.uuid(),
  categoryId: z.uuid(),
  /** Also suggest this category for the counterparty's later lines (an expense rule). */
  remember: z.boolean().default(false),
});

export const listTransactionsSchema = z.object({
  tab: z.enum(["review", "unmatched", "matched", "debits"]).default("review"),
  /** Lines given this expense category (its code), as the overview links them. */
  category: z
    .string()
    .regex(/^[a-z][a-z0-9_]{0,39}$/)
    .optional(),
  /** Lines booked in this month (`YYYY-MM`). */
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
    .optional(),
});

export const listIncomingSchema = listTransactionsSchema.pick({ month: true });
export const transactionIdSchema = z.object({ id: z.uuid() });

export const archiveExpenseRuleSchema = z.object({ id: z.uuid() });
