import { z } from "zod";

/** Client-safe schemas (no server imports): screens validate with them too. */

/** The sms.md account (ADR-069); the token is optional when editing. */
export const smsSettingsSchema = z.object({
  token: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().trim().min(16).max(200).optional(),
  ),
  /** Alphanumeric sender ID: operators accept up to 11 characters. */
  sender: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9][A-Za-z0-9 .-]{0,10}$/, { message: "errors.smsSender" }),
});
