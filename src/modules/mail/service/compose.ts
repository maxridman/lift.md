/**
 * Writing mail (ADR-065, M9 phase 6): a reply, forward or new message is
 * stored with the address's signature and queued; the worker sends it through
 * Gmail (service/send.ts), and the sync then brings it back like any sent
 * mail. The browser chooses the message's id, so sending a form twice stores
 * one message. Audit rows hold counts and kinds, never addresses, subjects or
 * text.
 */
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { assertAttachable, describeFiles, type UploadPolicy } from "@/modules/documents";
import type { ActorContext } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import * as mq from "../db/mailboxes";
import * as q from "../db/outgoing";
import * as tq from "../db/threads";
import { cleanLine, recipientAddress } from "../engine/compose";
import {
  MAX_BODY_CHARS,
  MAX_OUTGOING_BYTES,
  MAX_OUTGOING_FILES,
  MAX_RECIPIENTS,
  OUTGOING_KINDS,
  type OutgoingKind,
  type OutgoingStatus,
} from "../engine/model";
import { snippetOf, storable } from "../engine/rules";
import type { StaffContacts } from "../ports";
import { authorizeAny, canWork, readableMailbox } from "./access";
import { OUTGOING_REQUESTED } from "./events";
import { signatureOf, signatureValues } from "./signatures";

const WRITE = ["mail.connect", "mail.inbox.work"] as const;
const ENTITY = "mail_outgoing";
/** How long a sent message is still shown as "sent" while the sync brings it back. */
const SENT_SHOWN_MS = 10 * 60 * 1000;
/** One that did not reach everyone is shown for three days. */
const REFUSED_SHOWN_MS = 3 * 24 * 60 * 60 * 1000;

/** Files a person adds to a message (direct upload, checked and scanned like any other). */
export const MAIL_ATTACHMENTS: UploadPolicy = {
  ownerModule: "mail",
  permission: "mail.connect",
  allowedTypes: ["pdf", "jpg", "png", "webp", "heic", "mp4", "mov", "xlsx", "docx", "pptx"],
  privateName: true,
};

const recipients = z.array(
  z
    .string()
    .max(320)
    .transform((value, ctx) => {
      const a = recipientAddress(value);
      if (a) return a;
      ctx.addIssue({ code: "custom", message: "invalid address" });
      return z.NEVER;
    }),
);
const bounded = recipients.max(MAX_RECIPIENTS).default([]);

export const requestOutgoingSchema = z
  .object({
    id: z.uuid(),
    mailboxId: z.uuid(),
    kind: z.enum(OUTGOING_KINDS),
    /** The message answered or forwarded; not for a new one. */
    sourceMessageId: z.uuid().nullish(),
    to: recipients.min(1).max(MAX_RECIPIENTS),
    cc: bounded,
    bcc: bounded,
    subject: z
      .string()
      .max(2000)
      .transform((s) => cleanLine(s)),
    body: z.string().max(MAX_BODY_CHARS).transform(storable),
    fileIds: z.array(z.uuid()).max(MAX_OUTGOING_FILES).default([]),
    /** Attachments of the forwarded message that go along. */
    forwardAttachmentIds: z.array(z.uuid()).max(MAX_OUTGOING_FILES).default([]),
  })
  .refine((v) => (v.kind === "new") === !v.sourceMessageId, {
    path: ["sourceMessageId"],
    message: "a reply or forward names its message",
  })
  .refine((v) => v.kind === "forward" || v.forwardAttachmentIds.length === 0, {
    path: ["forwardAttachmentIds"],
    message: "only a forward takes attachments along",
  })
  .refine((v) => v.to.length + v.cc.length + v.bcc.length <= MAX_RECIPIENTS, {
    path: ["to"],
    message: "too many recipients",
  })
  .refine((v) => v.fileIds.length + v.forwardAttachmentIds.length <= MAX_OUTGOING_FILES, {
    path: ["fileIds"],
    message: "too many files",
  });

/** The mailbox, if this user may write from it; 404 when they can't even read it. */
async function writableMailbox(db: DbExecutor, ctx: ActorContext, mailboxId: string) {
  const m = await readableMailbox(db, ctx, mailboxId);
  if (!canWork(ctx, m)) throw new Forbidden("mail.inbox.work");
  return m;
}

function requireActive(m: mq.MailboxRow): void {
  if (m.status !== "active") throw new Conflict("mailbox_inactive");
}

/** Bytes of the files that go along; refuses files that are not this user's or not ready. */
async function filesSize(tx: DbExecutor, ctx: ActorContext, fileIds: string[]): Promise<number> {
  if (fileIds.length === 0) return 0;
  await assertAttachable(tx, ctx, { fileIds }, MAIL_ATTACHMENTS);
  const files = await describeFiles(tx, ctx, { fileIds }, MAIL_ATTACHMENTS);
  if (files.length !== fileIds.length) throw new Conflict("files_not_ready");
  return files.reduce((sum, f) => sum + f.sizeBytes, 0);
}

async function forwardedSize(tx: DbExecutor, messageId: string, ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = (await tq.selectAttachments(tx, [messageId])).filter(
    (a) => ids.includes(a.id) && (a.state === "remote" || a.state === "stored"),
  );
  if (rows.length !== ids.length) throw new NotFound();
  return rows.reduce((sum, a) => sum + a.sizeBytes, 0);
}

/** Stores a message and queues it. Sending the same id again answers the stored one. */
export async function requestOutgoing(
  db: Db,
  ctx: ActorContext,
  deps: { contacts: Pick<StaffContacts, "own"> },
  input: z.input<typeof requestOutgoingSchema>,
): Promise<{ id: string; threadId: string | null }> {
  authorizeAny(ctx, ...WRITE);
  if (ctx.kind !== "user") throw new Forbidden(WRITE.join("|"));
  const userId = ctx.userId;
  const data = requestOutgoingSchema.parse(input);
  const fileIds = [...new Set(data.fileIds)];
  const forwardIds = [...new Set(data.forwardAttachmentIds)];
  return db.transaction(async (tx) => {
    const m = await writableMailbox(tx, ctx, data.mailboxId);
    const to = [...new Set(data.to)];
    const cc = [...new Set(data.cc)].filter((a) => !to.includes(a));
    const bcc = [...new Set(data.bcc)].filter((a) => !to.includes(a) && !cc.includes(a));
    const stored = {
      mailboxId: m.id,
      kind: data.kind,
      toAddresses: to,
      ccAddresses: cc,
      bccAddresses: bcc,
      subject: data.subject,
      body: data.body,
      attachmentFileIds: fileIds,
      forwardAttachmentIds: forwardIds,
    };
    const existing = await q.selectOutgoing(tx, data.id);
    if (existing) return sameRequest(existing, userId, stored);
    requireActive(m);
    const source = data.sourceMessageId ? await q.selectMessage(tx, data.sourceMessageId) : null;
    if (data.sourceMessageId && source?.mailboxId !== m.id) throw new NotFound();
    const bytes =
      (await filesSize(tx, ctx, fileIds)) +
      (source ? await forwardedSize(tx, source.id, forwardIds) : 0);
    if (bytes > MAX_OUTGOING_BYTES) {
      throw new Conflict("mail_too_large");
    }
    const values = await signatureValues(tx, ctx, deps.contacts, m);
    const signatureHtml = await signatureOf(tx, m.address, values);
    const inserted = await q.insertOutgoing(tx, {
      id: data.id,
      ...stored,
      threadId: source?.threadId ?? null,
      requestedBy: userId,
      sourceMessageId: source?.id ?? null,
      fromName: m.kind === "shared" ? m.displayName : cleanLine(values.name, 200),
      withSignature: signatureHtml !== null,
      signatureHtml,
    });
    if (!inserted) {
      const other = await q.selectOutgoing(tx, data.id);
      if (!other) throw new Conflict();
      return sameRequest(other, userId, stored);
    }
    await recordAudit(tx, ctx, {
      action: "mail.message.send",
      entityType: ENTITY,
      entityId: data.id,
      before: null,
      after: {
        mailboxId: m.id,
        kind: data.kind,
        recipients: to.length + cc.length + bcc.length,
        files: fileIds.length + forwardIds.length,
      },
    });
    await queue(tx, ctx, data.id);
    return { id: data.id, threadId: source?.threadId ?? null };
  });
}

function sameRequest(row: q.OutgoingRow, userId: string, asked: Partial<q.OutgoingRow>) {
  // Someone else's id, however it was learnt, answers nothing about their message.
  if (row.requestedBy !== userId || row.mailboxId !== asked.mailboxId) throw new Conflict();
  // Changed after a lost answer: the first version is already on its way, so say so.
  const same = (Object.keys(asked) as (keyof q.OutgoingRow)[]).every(
    (k) => JSON.stringify(row[k]) === JSON.stringify(asked[k]),
  );
  if (!same) throw new Conflict("mail_already_queued");
  return { id: row.id, threadId: row.threadId };
}

const queue = (tx: DbExecutor, ctx: ActorContext, outgoingId: string) =>
  emit(tx, ctx, {
    type: OUTGOING_REQUESTED,
    aggregateType: ENTITY,
    aggregateId: outgoingId,
    payload: { outgoingId },
  });

const idSchema = z.object({ outgoingId: z.uuid() });

/** A message not sent, if this user may write from its mailbox. */
async function failedOutgoing(tx: DbExecutor, ctx: ActorContext, outgoingId: string) {
  const row = await q.selectOutgoing(tx, outgoingId);
  if (!row) throw new NotFound();
  const m = await writableMailbox(tx, ctx, row.mailboxId);
  if (row.status !== "failed") throw new Conflict("mail_already_handled");
  return { row, m };
}

/** Sends a failed message again; the worker first checks whether Gmail already has it. */
export async function retryOutgoing(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof idSchema>,
): Promise<void> {
  authorizeAny(ctx, ...WRITE);
  const { outgoingId } = idSchema.parse(input);
  await db.transaction(async (tx) => {
    const { m } = await failedOutgoing(tx, ctx, outgoingId);
    requireActive(m);
    if (
      !(await q.moveOutgoing(tx, outgoingId, "failed", { status: "queued", queuedAt: new Date() }))
    ) {
      throw new Conflict("mail_already_handled");
    }
    await recordAudit(tx, ctx, {
      action: "mail.message.retry",
      entityType: ENTITY,
      entityId: outgoingId,
      before: { status: "failed" },
      after: { status: "queued" },
    });
    await queue(tx, ctx, outgoingId);
  });
}

/** Gives up on a failed message: it leaves the lists and is never sent. */
export async function discardOutgoing(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof idSchema>,
): Promise<void> {
  authorizeAny(ctx, ...WRITE);
  const { outgoingId } = idSchema.parse(input);
  await db.transaction(async (tx) => {
    await failedOutgoing(tx, ctx, outgoingId);
    if (!(await q.moveOutgoing(tx, outgoingId, "failed", { status: "discarded" }))) {
      throw new Conflict("mail_already_handled");
    }
    await recordAudit(tx, ctx, {
      action: "mail.message.discard",
      entityType: ENTITY,
      entityId: outgoingId,
      before: { status: "failed" },
      after: { status: "discarded" },
    });
  });
}

export interface OutgoingItem {
  id: string;
  kind: OutgoingKind;
  threadId: string | null;
  to: string[];
  subject: string;
  snippet: string;
  files: number;
  status: Exclude<OutgoingStatus, "discarded">;
  errorCode: string | null;
  /** Recipients the mail server refused although the others got it. */
  refused: string[];
  requestedAt: Date;
}

const listSchema = z.object({ mailboxId: z.uuid(), threadId: z.uuid().optional() });

/** Messages on their way, not sent, or sent moments ago, for those who read the mailbox. */
export async function listOutgoing(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listSchema>,
  deps: { now?: () => Date } = {},
): Promise<OutgoingItem[]> {
  authorizeAny(ctx, "mail.connect", "mail.inbox.read");
  const data = listSchema.parse(input);
  await readableMailbox(db, ctx, data.mailboxId);
  const now = (deps.now ?? (() => new Date()))();
  const rows = await q.selectOpenOutgoing(db, data, {
    sent: new Date(now.getTime() - SENT_SHOWN_MS),
    refused: new Date(now.getTime() - REFUSED_SHOWN_MS),
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as OutgoingKind,
    threadId: r.threadId,
    to: r.toAddresses,
    subject: r.subject,
    snippet: snippetOf(r.body),
    files: r.attachmentFileIds.length + r.forwardAttachmentIds.length,
    status: r.status as OutgoingItem["status"],
    errorCode: r.errorCode,
    refused: r.refusedAddresses,
    requestedAt: r.requestedAt,
  }));
}
