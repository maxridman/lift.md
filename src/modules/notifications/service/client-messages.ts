import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { actingUser, type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor, Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";
import { E164 } from "@/platform/phone";

import {
  type ClientMessageRow,
  type ClientTemplateRow,
  insertClientMessage,
  insertClientTemplate,
  selectClientMessages,
  selectClientTemplate,
  selectClientTemplates,
  selectMessagesAbout,
  updateClientTemplateRow,
  lockLatestAbout,
} from "../db/client-messages";
import { insertDelivery } from "../db/delivery";
import type { ClientChannel, ClientPurpose } from "../db/schema";
import {
  CLIENT_TEMPLATE_FIELDS,
  CLIENT_TEMPLATE_PURPOSES,
  createClientTemplateSchema,
  updateClientTemplateSchema,
} from "../schemas";
import { CLIENT_MESSAGE_TEMPLATE, DELIVERY_REQUESTED } from "./delivery";
import { smsAvailable } from "./sms";

/**
 * Messages to clients (CRM revision 2 PR H2, ADR-086): debtor reminders,
 * payment notices and stage notices, from templates the office manages.
 * The module that knows the facts (billing, sales, projects) checks its own
 * rights, fills the fields and asks here to queue the message; the worker
 * sends each email and SMS through `notifications.deliver`. Every message is
 * kept in an append-only log shown on the client.
 */
const MANAGE = "notifications.template.manage" as const;
const SEND = "notifications.client.send" as const;
const LOG_LIMIT = 100;

type Deps = { now?: () => Date };
const clock = (deps: Deps) => (deps.now ?? (() => new Date()))();

export type ClientTemplate = ClientTemplateRow;
export type ClientMessage = ClientMessageRow;
export type ClientFieldValues = Partial<Record<(typeof CLIENT_TEMPLATE_FIELDS)[number], string>>;

/** Replaces each known `{field}`; a field with no value is left empty. Pure. */
export function fillTemplate(text: string, values: ClientFieldValues): string {
  const known = new Set<string>(CLIENT_TEMPLATE_FIELDS);
  return text.replace(/\{([^{}]*)\}/g, (whole, name: string) =>
    known.has(name) ? (values[name as keyof ClientFieldValues] ?? "") : whole,
  );
}

/** The subject and text of a template in the client's language. Pure. */
export function renderClientTemplate(
  template: Pick<ClientTemplateRow, "name" | "subjectRo" | "subjectRu" | "bodyRo" | "bodyRu">,
  locale: "ro" | "ru",
  values: ClientFieldValues,
): { subject: string; body: string } {
  const subject = (locale === "ru" ? template.subjectRu : template.subjectRo) ?? template.name;
  const body = locale === "ru" ? template.bodyRu : template.bodyRo;
  return { subject: fillTemplate(subject, values), body: fillTemplate(body, values) };
}

export async function listClientTemplates(
  db: DbExecutor,
  ctx: ActorContext,
  input: { purpose?: ClientPurpose; activeOnly?: boolean } = {},
): Promise<ClientTemplate[]> {
  if (!can(ctx, MANAGE)) authorize(ctx, SEND);
  const purpose = z.enum(CLIENT_TEMPLATE_PURPOSES).optional().parse(input.purpose);
  return selectClientTemplates(db, { purpose, activeOnly: input.activeOnly ?? false });
}

export async function createClientTemplate(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createClientTemplateSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, MANAGE);
  const data = createClientTemplateSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const id = newId();
    await insertClientTemplate(tx, {
      id,
      ...data,
      createdBy: by,
      createdAt: at,
      updatedBy: by,
      updatedAt: at,
    });
    await recordAudit(tx, ctx, {
      action: "notifications.client_template.create",
      entityType: "client_template",
      entityId: id,
      after: { name: data.name, purpose: data.purpose, channel: data.channel, stage: data.stage },
    });
    return { id };
  });
}

export async function updateClientTemplate(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateClientTemplateSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, MANAGE);
  const { id, version, archived, ...data } = updateClientTemplateSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const at = clock(deps);
  return db.transaction(async (tx) => {
    const old = await selectClientTemplate(tx, id, { lock: true });
    if (!old) throw new NotFound();
    if (old.version !== version) throw new Conflict("stale_template");
    const archivedAt = archived ? (old.archivedAt ?? at) : null;
    await updateClientTemplateRow(tx, id, { ...data, archivedAt, updatedBy: by, updatedAt: at });
    await recordAudit(tx, ctx, {
      action: "notifications.client_template.update",
      entityType: "client_template",
      entityId: id,
      before: { name: old.name, channel: old.channel, archived: old.archivedAt !== null },
      after: { name: data.name, channel: data.channel, archived },
    });
    return { id };
  });
}

/** Where a client can be reached: addresses and E.164 phone numbers. */
export interface ClientContactPoints {
  clientId: string;
  locale: "ro" | "ru";
  emails: readonly string[];
  phones: readonly string[];
}

export interface ClientMessageRequest {
  purpose: ClientPurpose;
  templateId: string;
  channel: ClientChannel;
  to: ClientContactPoints;
  values: ClientFieldValues;
  /** What it is about, e.g. `sales.milestone` and its id; `key` narrows it (a stage). */
  related: { type: string; id: string; key?: string | null };
}

const relatedSchema = z.object({
  type: z.string().regex(/^[a-z_]+\.[a-z_]+$/),
  id: z.uuid(),
  key: z
    .string()
    .max(60)
    .nullish()
    .transform((v) => v ?? null),
});

/**
 * Queues one message to one client in the caller's transaction: an email to
 * each address and/or an SMS to each phone, as the channel says, and the log
 * row. The caller has checked its own right to the facts; this checks the
 * right to message clients. Refuses an archived template, a template of
 * another purpose, SMS before the sms.md account is saved, and a client
 * with no address or phone for the channel.
 */
/** The same message again within this time is refused (a double click, a retry). */
const REPEAT_WINDOW_MS = 10 * 60_000;
/** At most this many addresses and phones per client and message (SMS cost). */
const MAX_PER_CHANNEL = 3;
/** Longest SMS text (about 7 parts in Cyrillic) and stored text, after the fields are filled. */
const MAX_SMS_TEXT = 480;
const MAX_TEXT = 2000;

export async function queueClientMessage(
  tx: Tx,
  ctx: ActorContext,
  input: ClientMessageRequest,
  deps: Deps = {},
): Promise<{ id: string; deliveries: number }> {
  authorize(ctx, SEND);
  const by = actingUser(ctx, SEND);
  const related = relatedSchema.parse(input.related);
  const template = await selectClientTemplate(tx, z.uuid().parse(input.templateId));
  if (!template || template.archivedAt) throw new Conflict("template_unavailable");
  if (template.purpose !== input.purpose) throw new Conflict("template_wrong_purpose");
  const channel = z.enum(["sms", "email", "both"]).parse(input.channel);
  const emails =
    channel === "sms"
      ? []
      : [...new Set(input.to.emails.filter((e) => z.email().safeParse(e).success))].slice(
          0,
          MAX_PER_CHANNEL,
        );
  const phones =
    channel === "email"
      ? []
      : [...new Set(input.to.phones.filter((p) => E164.test(p)))].slice(0, MAX_PER_CHANNEL);
  if (phones.length && !(await smsAvailable(tx))) throw new Conflict("sms_not_set_up");
  if (!emails.length && !phones.length) throw new Conflict("no_recipient");

  const rendered = renderClientTemplate(template, input.to.locale, input.values);
  // One line, no control characters: the subject goes into a mail header.
  const subject = rendered.subject.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 300);
  const body = rendered.body;
  if (body.length > MAX_TEXT || (phones.length && body.length > MAX_SMS_TEXT)) {
    throw new Conflict("message_too_long");
  }
  const clientId = z.uuid().parse(input.to.clientId);
  const now = clock(deps);
  const last = await lockLatestAbout(tx, {
    clientId,
    purpose: input.purpose,
    relatedType: related.type,
    relatedId: related.id,
    relatedKey: related.key,
  });
  if (last?.status === "sent" && now.getTime() - last.createdAt.getTime() < REPEAT_WINDOW_MS) {
    throw new Conflict("recently_sent");
  }
  const id = newId();
  const recipients = [
    ...emails.map((to) => ({ channel: "email" as const, to })),
    ...phones.map((to) => ({ channel: "sms" as const, to })),
  ];
  await insertClientMessage(tx, {
    id,
    clientId,
    purpose: input.purpose,
    templateId: template.id,
    channel,
    subject: emails.length ? subject : null,
    body,
    recipients,
    status: "sent",
    relatedType: related.type,
    relatedId: related.id,
    relatedKey: related.key,
    createdBy: by,
    createdAt: now,
  });
  for (const r of recipients) {
    const deliveryId = newId();
    await insertDelivery(tx, {
      id: deliveryId,
      template: CLIENT_MESSAGE_TEMPLATE,
      channel: r.channel,
      recipient: r.to,
      locale: input.to.locale,
      data: r.channel === "email" ? { subject, text: body } : { text: body },
      relatedType: "notifications.client_message",
      relatedId: id,
      requestedBy: by,
    });
    await emit(tx, ctx, {
      type: DELIVERY_REQUESTED,
      aggregateType: "delivery",
      aggregateId: deliveryId,
      payload: { deliveryId },
    });
  }
  await recordAudit(tx, ctx, {
    action: "notifications.client_message.send",
    entityType: "client_message",
    entityId: id,
    // Counts only: the addresses and the text stay in the message log.
    after: {
      clientId: input.to.clientId,
      purpose: input.purpose,
      templateId: template.id,
      emails: emails.length,
      phones: phones.length,
      related: `${related.type}:${related.id}`,
    },
  });
  return { id, deliveries: recipients.length };
}

/** A "Not now" answer to a payment or stage notice: logged with the task it gave. */
export async function recordNoticePostponed(
  tx: Tx,
  ctx: ActorContext,
  input: {
    clientId: string;
    purpose: Exclude<ClientPurpose, "debtor_reminder">;
    related: { type: string; id: string; key?: string | null };
    taskId: string;
  },
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, SEND);
  const by = actingUser(ctx, SEND);
  const related = relatedSchema.parse(input.related);
  const clientId = z.uuid().parse(input.clientId);
  const last = await lockLatestAbout(tx, {
    clientId,
    purpose: input.purpose,
    relatedType: related.type,
    relatedId: related.id,
    relatedKey: related.key,
  });
  // Already put off and not sent since: the task exists, don't make another.
  if (last?.status === "postponed") throw new Conflict("already_postponed");
  const id = newId();
  await insertClientMessage(tx, {
    id,
    clientId,
    purpose: input.purpose,
    status: "postponed",
    relatedType: related.type,
    relatedId: related.id,
    relatedKey: related.key,
    taskId: z.uuid().parse(input.taskId),
    createdBy: by,
    createdAt: clock(deps),
  });
  await recordAudit(tx, ctx, {
    action: "notifications.client_message.postpone",
    entityType: "client_message",
    entityId: id,
    after: {
      purpose: input.purpose,
      taskId: input.taskId,
      related: `${related.type}:${related.id}`,
    },
  });
  return { id };
}

/** A client's messages, newest 100 (also for billing readers, who see the client's account). */
export async function listClientMessages(
  db: DbExecutor,
  ctx: ActorContext,
  input: { clientId: string },
): Promise<ClientMessage[]> {
  if (!can(ctx, SEND) && !can(ctx, "billing.read")) throw new Forbidden(SEND);
  return selectClientMessages(db, z.uuid().parse(input.clientId), LOG_LIMIT);
}

/** The messages and "Not now" answers about these things, newest first. */
export async function listMessagesAbout(
  db: DbExecutor,
  ctx: ActorContext,
  input: { relatedType: string; relatedIds: readonly string[] },
): Promise<ClientMessage[]> {
  authorize(ctx, SEND);
  const type = relatedSchema.shape.type.parse(input.relatedType);
  const ids = z.array(z.uuid()).max(500).parse(input.relatedIds);
  return selectMessagesAbout(db, type, ids);
}
