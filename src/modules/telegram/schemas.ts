import { z } from "zod";

/**
 * The subset of Telegram's Update (Bot API 9.x) the bot reads. Unknown
 * fields are kept as they come (the raw payload is stored); a field the bot
 * reads is validated here before use (docs/SECURITY.md: webhooks).
 */
const tgId = z.number().int().safe();

export const tgUserSchema = z.looseObject({
  id: tgId,
  is_bot: z.boolean(),
  first_name: z.string().max(256),
  last_name: z.string().max(256).optional(),
  username: z.string().max(64).optional(),
  language_code: z.string().max(16).optional(),
});
export type TgUser = z.infer<typeof tgUserSchema>;

export const tgChatSchema = z.looseObject({
  id: tgId,
  type: z.enum(["private", "group", "supergroup", "channel"]),
  title: z.string().max(255).optional(),
});

/** A message entity the bot reads: @mentions and text mentions (Max 2026-12-14: they give tasks). */
const entity = z.looseObject({
  type: z.string().max(32),
  offset: z.number().int().nonnegative(),
  length: z.number().int().nonnegative(),
  user: z.looseObject({ id: tgId, is_bot: z.boolean() }).optional(),
});

const fileRef = z.looseObject({
  file_id: z.string().min(1).max(256),
  file_unique_id: z.string().min(1).max(128),
  file_size: z.number().int().nonnegative().optional(),
});

export const tgMessageSchema = z.looseObject({
  message_id: tgId,
  date: z.number().int(),
  chat: tgChatSchema,
  from: tgUserSchema.optional(),
  text: z.string().max(4096).optional(),
  caption: z.string().max(1024).optional(),
  entities: z.array(entity).max(200).optional(),
  caption_entities: z.array(entity).max(200).optional(),
  media_group_id: z.string().max(64).optional(),
  // The message this one replies to (an answer to an office question, ADR-090).
  reply_to_message: z.looseObject({ message_id: tgId }).optional(),
  // Forwarded from someone else: whose words they are (the bot answers the forwarder's language).
  forward_origin: z.looseObject({ type: z.string().max(32) }).optional(),
  // A group became a supergroup: the old chat says where it went, the new one where it came from.
  migrate_to_chat_id: tgId.optional(),
  migrate_from_chat_id: tgId.optional(),
  photo: z.array(fileRef.extend({ width: z.number().int(), height: z.number().int() })).optional(),
  video: fileRef.optional(),
  voice: fileRef.optional(),
  audio: fileRef.optional(),
  document: fileRef.optional(),
  // A shared location (Max 2026-12-14: it finds the lift by its map pin). Live location
  // updates come as edited messages, which the bot doesn't take.
  location: z
    .looseObject({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
      horizontal_accuracy: z.number().min(0).max(1500).optional(),
    })
    .optional(),
});
export type TgMessage = z.infer<typeof tgMessageSchema>;

export const tgUpdateSchema = z.looseObject({
  update_id: tgId,
  message: tgMessageSchema.optional(),
  callback_query: z
    .looseObject({
      id: z.string().min(1).max(64),
      from: tgUserSchema,
      data: z.string().max(64).optional(),
      message: z.looseObject({ message_id: tgId, chat: tgChatSchema }).optional(),
    })
    .optional(),
  my_chat_member: z
    .looseObject({
      chat: tgChatSchema,
      from: tgUserSchema,
      new_chat_member: z.looseObject({
        status: z.enum(["creator", "administrator", "member", "restricted", "left", "kicked"]),
        /** An administrator's right to delete others' messages (bot v2 cleans closed visits). */
        can_delete_messages: z.boolean().optional(),
      }),
    })
    .optional(),
});
export type TgUpdate = z.infer<typeof tgUpdateSchema>;

/** What the webhook needs to store an update: its id (the rest is checked by the worker). */
export const webhookEnvelopeSchema = z.looseObject({ update_id: tgId.nonnegative() });

export const chatDecisionSchema = z.strictObject({
  chatId: z.uuid(),
  context: z.enum(["maintenance", "installation"]),
});
export const chatIdSchema = z.strictObject({ chatId: z.uuid() });
export const userIdSchema = z.strictObject({ userId: z.uuid() });

/** Server actions with no input (make a link code, unlink myself). */
export const noInputSchema = z.strictObject({});

/** The choices behind an open question's buttons (telegram.conversation.options). */
export const pickerOptionsSchema = z
  .strictObject({
    /** "lifts": the lifts of one installation project (bot v2, ADR-092). */
    list: z.enum(["elevators", "projects", "lifts"]),
    items: z.array(z.strictObject({ id: z.uuid(), label: z.string().min(1).max(200) })).max(10),
    /** The project whose lifts are asked about (list "lifts" only). */
    project: z.strictObject({ id: z.uuid(), label: z.string().min(1).max(200) }).optional(),
  })
  .refine((o) => o.list !== "lifts" || o.project !== undefined, "lifts_without_project");
export type PickerOptions = z.infer<typeof pickerOptionsSchema>;

/** The most suggestions a Queries page shows; the page says so when it is full. */
export const QUERIES_LIMIT = 200;

export const sectionSchema = z.object({ section: z.enum(["maintenance", "installation"]) });

/** A field the office left empty (a cleared input sends ""): take the suggestion's value. */
function blankIsNone<T extends z.ZodType>(inner: T) {
  return z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    inner.nullish(),
  );
}

const quantityText = z
  .string()
  .trim()
  .regex(/^[0-9]{1,9}([.,][0-9]{1,3})?$/)
  .transform((q) => q.replace(",", "."));

/**
 * What the office may correct before confirming a suggestion (M5 phase 8);
 * empty fields take the suggestion as it is. The service narrows the stop
 * reason to servicing's list.
 */
export const reviewFormSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  /** The day it happened (stop start, return, part installed); default the report's time. */
  day: blankIsNone(z.iso.date()),
  idleReason: blankIsNone(z.string().trim().min(1).max(40)),
  text: blankIsNone(z.string().trim().min(1).max(2000)),
  partName: blankIsNone(z.string().trim().min(1).max(200)),
  quantity: blankIsNone(quantityText),
  unit: blankIsNone(z.string().trim().min(1).max(10)),
});

export const rejectSuggestionSchema = z.object({
  id: z.uuid(),
  version: z.number().int().min(1),
  reason: z.string().trim().min(3).max(500),
});

/** The problems chart's period sizes (Max, 2026-12-14). */
export const ACTIVITY_BUCKETS = ["day", "week", "month", "quarter", "year"] as const;
export type ActivityBucket = (typeof ACTIVITY_BUCKETS)[number];

/** Search over a section's reports and their photos (CRM revision 2 PR G, ADR-084). */
export const reportSearchSchema = z.object({
  section: z.enum(["maintenance", "installation"]),
  q: z.string().trim().max(100).default(""),
  elevatorIds: z.array(z.uuid()).max(200).default([]),
  projectIds: z.array(z.uuid()).max(200).default([]),
  day: z.iso.date().nullish(),
});
export const REPORT_HITS_LIMIT = 100;
export const REPORT_MEDIA_LIMIT = 200;

/** Query card actions (CRM revision 2 T3, ADR-090); `messageId` is the card's anchor report. */
export const askQuerySchema = z.object({
  messageId: z.uuid(),
  /** The person asked; the report's sender when omitted. */
  toUserId: z.uuid().nullish(),
  text: z.string().trim().min(1).max(1000),
});

export const archiveQuerySchema = z.object({ messageId: z.uuid() });

export const queryTaskFormSchema = z.object({
  messageId: z.uuid(),
  title: z.string().trim().min(1).max(200),
  description: z
    .string()
    .trim()
    .max(5000)
    .nullish()
    .transform((v) => (v ? v : null)),
  assigneeId: z.uuid(),
  dueOn: z.iso.date().nullish(),
  // The tasks module's TASK_PRIORITIES (this file is also read by client screens).
  priority: z.enum(["urgent", "important", "standard"]).default("standard"),
});

export const projectBlockersSchema = z.object({ projectId: z.uuid() });

export const solveBlockerSchema = z.object({ id: z.uuid() });
