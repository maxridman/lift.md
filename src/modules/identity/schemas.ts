import { z } from "zod";

import { PERMISSION_CODES, ROLE_CODES } from "@/platform/actor";

/**
 * Input schemas for user administration, shared by the services (the
 * boundary) and the admin forms. Pure Zod: safe to import in client code.
 * Custom messages are next-intl keys (`errors.*`).
 */
export const LOCALES = ["ro", "ru", "en"] as const;
export const E164 = /^\+[1-9][0-9]{6,14}$/;
const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(E164, "errors.phone"));

export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.email().trim().max(320),
  phoneNumber: phoneSchema.optional().or(z.literal("").transform(() => undefined)),
  role: z.enum(ROLE_CODES),
  locale: z.enum(["ro", "ru", "en"]).default("ro"),
});

export const updateUserSchema = z.object({
  userId: z.uuid(),
  name: z.string().trim().min(2).max(200),
  phoneNumber: phoneSchema.nullable().or(z.literal("").transform(() => null)),
  locale: z.enum(["ro", "ru", "en"]),
});

export const setRoleSchema = z.object({ userId: z.uuid(), role: z.enum(ROLE_CODES) });

/** Grant, revoke and remove take an optional reason (Max 2026-12-12); empty becomes null. */
const optionalReason = z
  .string()
  .trim()
  .max(500)
  .nullish()
  .transform((v) => (v ? v : null));

export const overrideSchema = z.object({
  userId: z.uuid(),
  permission: z.enum(PERMISSION_CODES),
  effect: z.enum(["grant", "revoke"]),
  reason: optionalReason,
  /** Valid through this Chișinău day (inclusive); null = until removed. */
  expiresOn: z.iso.date().nullable().default(null),
});

export const removeOverrideSchema = z.object({
  userId: z.uuid(),
  permission: z.enum(PERMISSION_CODES),
  reason: optionalReason,
});

export const userIdSchema = z.object({ userId: z.uuid() });
export const deactivateSchema = z.object({
  userId: z.uuid(),
  reason: z.string().trim().min(5).max(500),
});
