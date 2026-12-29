import { createTranslator } from "next-intl";
import { z } from "zod";

import { describeFiles } from "@/modules/documents";
import { actingUser, type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";
import { formatDate, formatMonthRange } from "@/platform/dates";
import { newId } from "@/platform/ids";
import { formatMoney } from "@/platform/money";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden } from "@/platform/problem";

import en from "../../../../messages/en.json" with { type: "json" };
import ro from "../../../../messages/ro.json" with { type: "json" };
import ru from "../../../../messages/ru.json" with { type: "json" };
import { insertDelivery, selectDeliveries } from "../db/delivery";
import { DELIVERY_REQUESTED } from "./delivery";

/**
 * Document emails (M8 phase 3, ADR-061): a module asks for an email with its
 * own stored files attached; the worker sends it through `notifications.deliver`.
 * Each template fixes who may send it, whose files it attaches and under
 * which permission the worker reads them, and the exact data its text shows.
 * Plain text only, like the auth emails, so no value can inject markup.
 */

/** Statements in one email, each with its PDF: a client may have one per address (ADR-115). */
export const MAX_DOCUMENTS = 50;
/** All attachments of one email together, checked before queueing and again when sent. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

const bani = z.string().regex(/^-?[0-9]{1,15}$/);
const number = z.string().min(1).max(40);
const month = z.string().regex(/^[0-9]{4}-(0[1-9]|1[0-2])$/);

const BILLING_DOCUMENTS_DATA = z.strictObject({
  company: z.strictObject({
    name: z.string().min(1).max(200),
    email: z.email().max(320).nullable(),
    phone: z.string().max(60).nullable(),
  }),
  client: z.string().min(1).max(300),
  /** A servicing month (`YYYY-MM`), months up to it (a quarter), or a payment milestone's label. */
  period: z.discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("month"),
      month,
      fromMonth: month.optional(),
    }),
    z.strictObject({ kind: z.literal("milestone"), label: z.string().min(1).max(200) }),
  ]),
  statements: z
    .array(z.strictObject({ number, totalBani: bani }))
    .min(1)
    .max(MAX_DOCUMENTS),
  /** The e-Factura invoice (the fiscal document lives there; no PDF of it is attached). */
  invoice: z
    .strictObject({
      reference: z.string().max(60).nullable(),
      totalBani: bani,
      dueDate: z.iso.date().nullable(),
    })
    .nullable(),
  /** What the sent-mail log and a failure bell call it (statement number or month). */
  reference: z.string().min(1).max(60),
});

export const DOCUMENT_TEMPLATES = {
  "billing.documents": {
    /** Who may ask for it. */
    send: "billing.email.send",
    /** Whose files it attaches, read under this permission. */
    ownerModule: "billing",
    read: "billing.read",
    /** What the email may say. */
    data: BILLING_DOCUMENTS_DATA,
    /** The related object kinds it may name. */
    related: ["billing.statement", "billing.invoice"],
    /** The bell rung to `send` holders when it fails after every retry. */
    failed: "billing.email.failed",
  },
} as const satisfies Record<
  string,
  {
    send: PermissionCode;
    ownerModule: string;
    read: PermissionCode;
    data: z.ZodType;
    related: readonly string[];
    failed: "billing.email.failed";
  }
>;
export type DocumentTemplate = keyof typeof DOCUMENT_TEMPLATES;
export type DocumentLocale = "ro" | "ru";

export function isDocumentTemplate(template: string): template is DocumentTemplate {
  return Object.hasOwn(DOCUMENT_TEMPLATES, template);
}

const requestSchema = z.object({
  template: z.enum(Object.keys(DOCUMENT_TEMPLATES) as [DocumentTemplate, ...DocumentTemplate[]]),
  recipient: z.email().max(320),
  locale: z.enum(["ro", "ru"]),
  data: z.record(z.string(), z.unknown()),
  fileIds: z.array(z.uuid()).min(1).max(MAX_DOCUMENTS),
  related: z.object({ type: z.string().min(3).max(60), id: z.uuid() }),
});
export type DocumentEmailRequest = z.input<typeof requestSchema>;

/**
 * Queues one document email in the caller's transaction (its audit row
 * records the business action). Checks the template's send and read
 * permissions, its data, that every file is a verified file of its owner
 * module, and the attachment size, so a request that can't be sent is
 * refused now rather than failing in the worker. Returns the delivery id.
 */
export async function requestDocumentEmail(
  tx: DbExecutor,
  ctx: ActorContext,
  input: DocumentEmailRequest,
): Promise<string> {
  const template = requestSchema.shape.template.safeParse(input.template);
  if (!template.success) throw new Forbidden();
  const spec = DOCUMENT_TEMPLATES[template.data];
  authorize(ctx, spec.send);
  authorize(ctx, spec.read);
  const request = requestSchema.parse(input);
  const by = actingUser(ctx, spec.send);
  const data = spec.data.parse(request.data);
  if (!(spec.related as readonly string[]).includes(request.related.type)) throw new Forbidden();
  const fileIds = [...new Set(request.fileIds)];
  const files = await describeFiles(
    tx,
    ctx,
    { fileIds },
    { ownerModule: spec.ownerModule, permission: spec.read },
  );
  if (files.length !== fileIds.length) throw new Conflict("attachment_missing");
  const total = files.reduce((sum, f) => sum + Number(f.sizeBytes), 0);
  if (total > MAX_ATTACHMENT_BYTES) throw new Conflict("attachments_too_large");

  const id = newId();
  await insertDelivery(tx, {
    id,
    template: request.template,
    channel: "email",
    recipient: request.recipient,
    locale: request.locale,
    data,
    attachments: fileIds.map((fileId) => ({ fileId })),
    relatedType: request.related.type,
    relatedId: request.related.id,
    requestedBy: by,
  });
  await emit(tx, ctx, {
    type: DELIVERY_REQUESTED,
    aggregateType: "delivery",
    aggregateId: id,
    payload: { deliveryId: id },
  });
  return id;
}

const MESSAGES = { ro, ru, en } as const;

/** Renders a document email's subject and plain text in the client's language. */
export function renderDocumentEmail(
  template: DocumentTemplate,
  locale: DocumentLocale,
  raw: unknown,
): { subject: string; text: string; replyTo: string | undefined } {
  const data = DOCUMENT_TEMPLATES[template].data.parse(raw);
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "emails.billingDocuments",
  });
  const money = (v: string) => formatMoney(BigInt(v));
  const period =
    data.period.kind === "month"
      ? t("periodMonth", {
          month: formatMonthRange(
            data.period.fromMonth ?? data.period.month,
            data.period.month,
            locale,
          ),
        })
      : t("periodMilestone", { label: data.period.label });
  const lines = [
    t("greeting"),
    t("intro", { count: data.statements.length, period }),
    data.statements
      .map((s) => `- ${t("statement", { number: s.number, total: money(s.totalBani) })}`)
      .join("\n"),
  ];
  if (data.invoice) {
    const invoice = t("invoice", {
      reference: data.invoice.reference ?? t("invoicePending"),
      total: money(data.invoice.totalBani),
    });
    lines.push(
      data.invoice.dueDate
        ? `${invoice} ${t("dueDate", { date: formatDate(data.invoice.dueDate) })}`
        : invoice,
    );
  }
  lines.push(t("questions"));
  const contact = [data.company.phone, data.company.email].filter(Boolean).join(", ");
  lines.push(contact ? `${data.company.name}\n${contact}` : data.company.name);
  return {
    subject: t("subject", { period, company: data.company.name }),
    text: lines.join("\n\n"),
    replyTo: data.company.email ?? undefined,
  };
}

const listSchema = z.object({
  relatedType: z.string().min(3).max(60),
  relatedIds: z.array(z.uuid()).max(500),
});

export interface DocumentDelivery {
  id: string;
  template: DocumentTemplate;
  relatedId: string;
  recipient: string;
  status: "queued" | "sent" | "failed";
  attempts: number;
  requestedBy: string | null;
  createdAt: string;
  sentAt: string | null;
  reference: string | null;
}

/**
 * The sent-mail log of some objects (newest first): needs the read
 * permission of every template that may name that kind of object. The
 * last error is never shown (it may quote a server's reply).
 */
export async function listDocumentDeliveries(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listSchema>,
): Promise<DocumentDelivery[]> {
  // The permission depends on the kind of object: an unknown kind is refused before parsing.
  const kind = typeof input?.relatedType === "string" ? input.relatedType : "";
  const templates = (Object.keys(DOCUMENT_TEMPLATES) as DocumentTemplate[]).filter((k) =>
    (DOCUMENT_TEMPLATES[k].related as readonly string[]).includes(kind),
  );
  if (!templates.length) throw new Forbidden();
  for (const k of templates) authorize(ctx, DOCUMENT_TEMPLATES[k].read);
  const { relatedType, relatedIds } = listSchema.parse(input);
  if (!relatedIds.length) return [];
  const rows = await selectDeliveries(db, { templates, relatedType, relatedIds });
  return rows.map((r) => ({
    id: r.id,
    template: r.template as DocumentTemplate,
    relatedId: r.relatedId!,
    recipient: r.recipient,
    status: r.status as DocumentDelivery["status"],
    attempts: r.attempts,
    requestedBy: r.requestedBy,
    createdAt: r.createdAt.toISOString(),
    sentAt: r.sentAt?.toISOString() ?? null,
    reference: typeof r.data?.reference === "string" ? r.data.reference : null,
  }));
}
