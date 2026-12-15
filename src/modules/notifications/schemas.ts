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

/** Client message templates (CRM revision 2 PR H2, ADR-086). */
export const CLIENT_TEMPLATE_PURPOSES = [
  "debtor_reminder",
  "payment_notice",
  "stage_notice",
] as const;
export const CLIENT_TEMPLATE_CHANNELS = ["sms", "email", "both"] as const;
/** The `{fields}` a template may use; anything else is refused when saving. */
export const CLIENT_TEMPLATE_FIELDS = [
  "client",
  "amount",
  "dueDate",
  "reference",
  "project",
  "stage",
  "company",
] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const body = z
  .string()
  .trim()
  .min(1)
  .max(1000)
  .refine((v) => unknownFields(v).length === 0, { message: "errors.templateField" });

/** Field names in `{braces}` that templates do not know. */
export function unknownFields(text: string): string[] {
  const known = new Set<string>(CLIENT_TEMPLATE_FIELDS);
  return [...text.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]!).filter((f) => !known.has(f));
}

const templateFields = {
  name: z.string().trim().min(1).max(80),
  purpose: z.enum(CLIENT_TEMPLATE_PURPOSES),
  channel: z.enum(CLIENT_TEMPLATE_CHANNELS),
  /** A stage notice can name the project stage it is for. */
  stage: z
    .union([z.literal(""), z.string().regex(/^[a-z_]{1,40}$/)])
    .nullish()
    .transform((v) => v || null),
  subjectRo: optionalText(200),
  subjectRu: optionalText(200),
  bodyRo: body,
  bodyRu: body,
};
const stageOnlyForStageNotices = (v: { purpose: string; stage: string | null }) =>
  v.stage === null || v.purpose === "stage_notice";

export const createClientTemplateSchema = z
  .object(templateFields)
  .refine(stageOnlyForStageNotices, { path: ["stage"], message: "errors.stageOnlyForStage" });

export const updateClientTemplateSchema = z
  .object({
    id: z.uuid(),
    version: z.number().int().min(1),
    archived: z.boolean().default(false),
    ...templateFields,
  })
  .refine(stageOnlyForStageNotices, { path: ["stage"], message: "errors.stageOnlyForStage" });

/** What a send asks for: the template and the channels (the template's by default). */
export const clientSendSchema = z.object({
  templateId: z.uuid(),
  channel: z.enum(CLIENT_TEMPLATE_CHANNELS),
});

/** The send drawer's own check: template and channel; the ids it carries pass through to the action, which checks them. */
export const clientSendFormSchema = clientSendSchema.loose();
