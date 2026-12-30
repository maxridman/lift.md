import { z } from "zod";

import { PERMISSION_CODES } from "@/platform/actor";
import { E164, toE164 } from "@/platform/phone";

import { PHOTO_MAX_BYTES } from "./engine/photo";
import { SESSION_CLASSES } from "./engine/session-policy";

/**
 * Input schemas for user administration, shared by the services (the
 * boundary) and the admin forms. Pure Zod: safe to import in client code.
 * Custom messages are next-intl keys (`errors.*`).
 */
export const LOCALES = ["ro", "ru", "en"] as const;
export { E164 };
/** "068 822 822", "68822822" and "+373 68 822 822" are all stored as +37368822822. */
const phoneSchema = z
  .string()
  .trim()
  .transform((v) => toE164(v) ?? v)
  .pipe(z.string().regex(E164, "errors.phone"));

/** The work email a user signs in with; codes and password links go there. */
const emailSchema = z.email().trim().max(320);

/** A built-in or custom role's code; whether it exists is checked against identity.role. */
export const roleCodeSchema = z.string().regex(/^[a-z_]{2,40}$/);

export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(200),
  email: emailSchema,
  phoneNumber: phoneSchema.optional().or(z.literal("").transform(() => undefined)),
  role: roleCodeSchema,
  locale: z.enum(["ro", "ru", "en"]).default("ro"),
});

export const updateUserSchema = z.object({
  userId: z.uuid(),
  name: z.string().trim().min(2).max(200),
  /** Left out when the admin did not touch it, so a stale page never puts an old email back. */
  email: emailSchema.optional(),
  phoneNumber: phoneSchema.nullable().or(z.literal("").transform(() => null)),
  locale: z.enum(["ro", "ru", "en"]),
});

export const setRoleSchema = z.object({ userId: z.uuid(), role: roleCodeSchema });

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
/** Lower case, so comparing ids in code agrees with Postgres (which ignores case). */
const lowerUuid = z.uuid().transform((id) => id.toLowerCase());
export const deactivateSchema = z.object({
  userId: lowerUuid,
  reason: z.string().trim().min(5).max(500),
});
/** An admin makes a user's trusted devices forget them (ADR-068). */
export const forgetDevicesSchema = deactivateSchema;
/** An admin ends one session of a user from the user page. */
export const endSessionSchema = z.object({ userId: lowerUuid, sessionId: lowerUuid });

const roleName = z.string().trim().min(1).max(80);

/** A role as the Global Admin edits it (ADR-045). Names only for custom roles. */
const roleFields = {
  names: z.object({ ro: roleName, ru: roleName, en: roleName }),
  sessionClass: z.enum(SESSION_CLASSES),
  permissions: z.array(z.enum(PERMISSION_CODES)).max(PERMISSION_CODES.length),
};

export const createRoleSchema = z.object(roleFields);

export const updateRoleSchema = z.object({
  code: roleCodeSchema,
  names: roleFields.names.optional(),
  sessionClass: roleFields.sessionClass,
  permissions: roleFields.permissions,
});

export const roleRefSchema = z.object({ code: roleCodeSchema });

/** A profile photo: the browser's small square JPEG as base64 (4 characters per 3 bytes). */
export const setPhotoSchema = z.object({
  userId: z.uuid(),
  jpeg: z.base64().max(Math.ceil(PHOTO_MAX_BYTES / 3) * 4),
});
