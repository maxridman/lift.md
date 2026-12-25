/**
 * Worker (`mail.send`): sends a stored message through Gmail (ADR-065). Gmail
 * has no "send once" call, so an attempt whose answer was lost may still have
 * gone out: every later attempt first looks for the message in Gmail, by our
 * Message-ID and by our own header, and only sends it when it isn't there.
 */
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ObjectStorage, readStoredFile } from "@/modules/documents";
import { notifyUsers } from "@/modules/notifications";
import { type ActorContext, authorize } from "@/platform/actor";
import { formatDateTime } from "@/platform/dates";
import type { Db } from "@/platform/db/transaction";
import { DomainError } from "@/platform/problem";

import * as mq from "../db/mailboxes";
import * as q from "../db/outgoing";
import * as tq from "../db/threads";
import {
  buildBody,
  cidAttribute,
  outgoingMessageId,
  type QuotedMessage,
  referencesOf,
} from "../engine/compose";
import { MAX_MESSAGE_BYTES, MAX_OUTGOING_BYTES, type OutgoingKind } from "../engine/model";
import { gatewayErrorCode, type MailboxClient } from "../ports";
import { buildMime, type MimeInput, OWN_ID_HEADER } from "./build-mime";
import { htmlToText } from "./html";
import { secretContext, type WorkerDeps } from "./mailboxes";
import { attachmentParts, partOf } from "./parse-message";

const ENTITY = "mail_outgoing";
/** A second attempt waits at least this long: the first may still be running. */
const ATTEMPT_GAP_MS = 60_000;
/** A queued message nobody has tried for this long lost its job. */
const STUCK_MS = 2 * 60 * 60 * 1000;
/** Recent sent messages read when the Message-ID search finds nothing. */
const LOOKBACK = 25;
/** Google refused it, so it was not sent and trying again changes nothing. */
const FATAL = new Set(["invalid_grant", "refused"]);

export interface SendDeps extends WorkerDeps {
  storage: ObjectStorage;
}

export type SendOutcome =
  | { outcome: "skipped" }
  | { outcome: "sent"; mailboxId: string }
  | { outcome: "failed"; code: string };

/** A reason the message can't be sent as it is (shown to the writer). */
class Unsendable extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const payloadSchema = z.object({ outgoingId: z.uuid() });

export async function runSend(
  db: Db,
  ctx: ActorContext,
  deps: SendDeps,
  payload: unknown,
  options: { lastAttempt?: boolean } = {},
): Promise<SendOutcome> {
  authorize(ctx, "mail.connect");
  const { outgoingId } = payloadSchema.parse(payload);
  const now = (deps.now ?? (() => new Date()))();
  const current = await q.selectOutgoing(db, outgoingId);
  if (current?.status !== "queued") return { outcome: "skipped" };
  const claimed = await db.transaction((tx) =>
    q.claimOutgoing(tx, outgoingId, now, new Date(now.getTime() - ATTEMPT_GAP_MS)),
  );
  // Another attempt may still be running: the queue tries again later.
  if (!claimed) throw new Error("an earlier attempt has not finished");
  const { row, attemptedBefore } = claimed;

  try {
    const m = await mq.selectMailbox(db, row.mailboxId);
    const sealed = m && (await mq.selectSecret(db, m.id));
    if (!sealed || (m.status !== "active" && m.status !== "paused")) {
      throw new Unsendable("mailbox_inactive");
    }
    const client = deps.gateway.forMailbox(deps.box.open(sealed, secretContext(m.id)));
    const messageId = outgoingMessageId(row.id, m.address);
    const earlier = attemptedBefore ? await findSent(client, row, messageId) : null;
    const gmailId = earlier ?? (await send(db, ctx, deps, client, row, m, messageId));
    await markSent(db, ctx, row, gmailId, now);
    return { outcome: "sent", mailboxId: m.id };
  } catch (error) {
    const code = error instanceof Unsendable ? error.code : gatewayErrorCode(error);
    const final = error instanceof Unsendable || (code !== null && FATAL.has(code));
    if (!final && !options.lastAttempt) throw error;
    const shown = error instanceof Unsendable ? error.code : (code ?? "unavailable");
    await markFailed(db, ctx, row, shown);
    // Nobody expected this one: the job fails too, so it reaches the log.
    if (code === null) throw error;
    return { outcome: "failed", code: shown };
  }
}

/** The Gmail id of this message if an earlier attempt did send it. */
async function findSent(
  client: MailboxClient,
  row: q.OutgoingRow,
  messageId: string,
): Promise<string | null> {
  const found = await client.findByMessageId(messageId);
  if (found) return found;
  // Gmail can replace the Message-ID; our own header stays.
  const { messages } = await client.listMessages("in:sent newer_than:3d");
  for (const { id } of messages.slice(0, LOOKBACK)) {
    const meta = await client.getMeta(id).catch((error: unknown) => {
      if (gatewayErrorCode(error) === "not_found") return null;
      throw error;
    });
    if (meta?.headers[OWN_ID_HEADER.toLowerCase()] === row.id) return id;
  }
  return null;
}

async function send(
  db: Db,
  ctx: ActorContext,
  deps: SendDeps,
  client: MailboxClient,
  row: q.OutgoingRow,
  m: mq.MailboxRow,
  messageId: string,
): Promise<string> {
  const kind = row.kind as OutgoingKind;
  const source = row.sourceMessageId ? await q.selectMessage(db, row.sourceMessageId) : null;
  const reply = kind === "reply" || kind === "reply_all";
  const headers = source && reply ? await headersOf(client, source.gmailId) : {};
  const forwarded =
    source && kind === "forward"
      ? await forwardedParts(db, client, source, row.forwardAttachmentIds)
      : [];
  const body = buildBody({
    kind,
    body: row.body,
    signatureHtml: row.signatureHtml,
    signatureText: row.signatureHtml ? htmlToText(row.signatureHtml) : null,
    quote: source ? await quoteOf(db, source) : null,
    inline: new Set(forwarded.flatMap((f) => (f.cid ? [f.cid] : []))),
  });
  const raw = await buildMime({
    id: row.id,
    messageId,
    from: { name: row.fromName, address: m.address },
    to: row.toAddresses,
    cc: row.ccAddresses,
    bcc: row.bccAddresses,
    subject: row.subject,
    ...body,
    ...referencesOf(headers),
    attachments: [...(await uploadedFiles(db, ctx, deps, row.attachmentFileIds)), ...forwarded],
  });
  if (raw.length > MAX_MESSAGE_BYTES) throw new Unsendable("too_large");
  const thread = reply && row.threadId ? await tq.selectThread(db, row.threadId) : null;
  return (await client.send(raw, thread?.gmailThreadId)).id;
}

/** The answered message's threading headers; none when Gmail no longer has it. */
async function headersOf(client: MailboxClient, gmailId: string): Promise<Record<string, string>> {
  try {
    return (await client.getMeta(gmailId)).headers;
  } catch (error) {
    if (gatewayErrorCode(error) === "not_found") return {};
    throw error;
  }
}

type SourceRow = NonNullable<Awaited<ReturnType<typeof q.selectMessage>>>;

async function quoteOf(db: Db, source: SourceRow): Promise<QuotedMessage> {
  const people = await tq.selectParticipants(db, [source.id]);
  const list = (role: string) =>
    people
      .filter((p) => p.role === role)
      .map((p) => (p.name ? `${p.name} <${p.address}>` : p.address))
      .join(", ");
  return {
    from: list("from"),
    to: list("to"),
    cc: list("cc"),
    subject: source.subject,
    sentAt: formatDateTime(source.sentAt),
    text: source.bodyText,
    html: source.bodyHtml,
  };
}

/** The chosen attachments of a forwarded message, and the pictures shown inside its text. */
async function forwardedParts(
  db: Db,
  client: MailboxClient,
  source: SourceRow,
  chosen: readonly string[],
): Promise<MimeInput["attachments"]> {
  const rows = (await tq.selectAttachments(db, [source.id])).flatMap((a) => {
    const part = partOf(a.gmailAttachmentId);
    const inline =
      a.contentId !== null &&
      a.mimeType.startsWith("image/") &&
      (source.bodyHtml?.includes(cidAttribute(a.contentId)) ?? false);
    const usable = a.state === "remote" || a.state === "stored";
    return part !== null && usable && (inline || chosen.includes(a.id))
      ? [{ ...a, part, inline }]
      : [];
  });
  if (rows.length === 0) return [];
  let raw: Buffer;
  try {
    raw = (await client.getRaw(source.gmailId)).raw;
  } catch (error) {
    if (gatewayErrorCode(error) === "not_found") throw new Unsendable("source_gone");
    throw error;
  }
  const parts = await attachmentParts(
    raw,
    rows.map((r) => r.part),
  );
  return rows.flatMap((r) => {
    const content = parts.get(r.part);
    if (!content) {
      if (chosen.includes(r.id)) throw new Unsendable("source_gone");
      return [];
    }
    return [
      {
        filename: r.filename,
        content,
        contentType: r.mimeType,
        ...(r.inline && r.contentId ? { cid: r.contentId } : {}),
      },
    ];
  });
}

async function uploadedFiles(
  db: Db,
  ctx: ActorContext,
  deps: SendDeps,
  fileIds: readonly string[],
): Promise<MimeInput["attachments"]> {
  const out: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const fileId of fileIds) {
    try {
      const f = await readStoredFile(db, ctx, deps.storage, {
        fileId,
        ownerModule: "mail",
        permission: "mail.connect",
        maxBytes: MAX_OUTGOING_BYTES,
        // Only a scanned file leaves the platform.
        servable: true,
      });
      out.push({
        filename: f.originalName,
        content: Buffer.from(f.bytes),
        contentType: f.mimeType,
      });
    } catch (error) {
      if (error instanceof DomainError) throw new Unsendable("file_unavailable");
      throw error;
    }
  }
  return out;
}

async function markSent(
  db: Db,
  ctx: ActorContext,
  row: q.OutgoingRow,
  gmailId: string,
  at: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    const set = { status: "sent" as const, gmailId, sentAt: at, errorCode: null };
    if (!(await q.moveOutgoing(tx, row.id, "queued", set))) return;
    await recordAudit(tx, ctx, {
      action: "mail.message.sent",
      entityType: ENTITY,
      entityId: row.id,
      before: { status: "queued" },
      after: { status: "sent" },
    });
  });
}

/** Records why it was not sent and tells the writer in the bell (no address, subject or text). */
async function markFailed(
  db: Db,
  ctx: ActorContext,
  row: Pick<q.OutgoingRow, "id" | "requestedBy" | "mailboxId" | "threadId">,
  code: string,
): Promise<void> {
  await db.transaction(async (tx) => {
    const set = { status: "failed" as const, errorCode: code };
    if (!(await q.moveOutgoing(tx, row.id, "queued", set))) return;
    await recordAudit(tx, ctx, {
      action: "mail.message.failed",
      entityType: ENTITY,
      entityId: row.id,
      before: { status: "queued" },
      after: { status: "failed", errorCode: code },
    });
    await notifyUsers(tx, ctx, {
      template: "mail.send.failed",
      userIds: [row.requestedBy],
      data: { mailboxId: row.mailboxId, ...(row.threadId ? { threadId: row.threadId } : {}) },
    });
  });
}

/** Worker sweep: a queued message whose job was lost is marked failed, so its writer can retry. */
export async function failStuckOutgoing(
  db: Db,
  ctx: ActorContext,
  now: Date = new Date(),
): Promise<number> {
  authorize(ctx, "mail.connect");
  const ids = await q.selectStuckOutgoing(db, new Date(now.getTime() - STUCK_MS));
  for (const id of ids) {
    const row = await q.selectOutgoing(db, id);
    if (row) await markFailed(db, ctx, row, "unavailable");
  }
  return ids.length;
}
