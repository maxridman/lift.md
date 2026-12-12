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
