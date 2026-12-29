/**
 * Worker (`mail.send`): sends a stored message through its mailbox
 * (ADR-065). Neither Gmail nor SMTP has a "send once" call, so an attempt whose
 * answer was lost may still have gone out: every later attempt first looks for
 * the message in the mailbox, by our Message-ID and by our own header. Gmail
 * files what it sends at once, so what isn't there is sent again. Zoho's copy
 * may come late or not at all (ADR-112), so there the writer decides.
 */
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { fileState, type ObjectStorage, readStoredFile } from "@/modules/documents";
import { notifyUsers } from "@/modules/notifications";
import { type ActorContext, authorize } from "@/platform/actor";
import { formatDateTime } from "@/platform/dates";
import type { Db, Tx } from "@/platform/db/transaction";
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
import { gatewayErrorCode } from "../ports";
import { runFetchAttachments } from "./attachments";
import { buildMime, type MimeInput } from "./build-mime";
import { htmlToText } from "./html";
import { type MailClient, type MailServers, type OutgoingMail, withMailbox } from "./mail-client";

const ENTITY = "mail_outgoing";
/** A second attempt waits at least this long: the first may still be running. */
const ATTEMPT_GAP_MS = 60_000;
/** A queued message nobody has tried for this long lost its job. */
const STUCK_MS = 2 * 60 * 60 * 1000;
/** The provider refused it, so it was not sent and trying again changes nothing. */
const FATAL = new Set(["invalid_grant", "refused", "imap_off"]);
/** It may have been sent and may not: only the writer can tell (service/compose.ts, retry). */
const UNCONFIRMED = "unconfirmed";
/** A forwarded file just fetched from the mailbox is scanned within seconds; then the queue tries later. */
const SCAN_WAITS = 20;
const SCAN_WAIT_MS = 1_000;
const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface SendDeps extends MailServers {
  now?: () => Date;
  storage: ObjectStorage;
  /** Waits between looks at a file being scanned (tests run the scan here). */
  wait?: (ms: number) => Promise<void>;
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
  const row = await db.transaction((tx) =>
    q.claimOutgoing(tx, outgoingId, now, new Date(now.getTime() - ATTEMPT_GAP_MS)),
  );
  // Another attempt may still be running: the queue tries again later.
  if (!row) throw new Error("an earlier attempt has not finished");
  /** True while an attempt that ends here has surely sent nothing. */
  let unsent = true;
  let smtp = false;

  try {
    const m = await mq.selectMailbox(db, row.mailboxId);
    smtp = m?.provider === "zoho";
    const sealed = m && (await mq.selectSecret(db, m.id));
    if (!sealed || (m.status !== "active" && m.status !== "paused")) {
      throw new Unsendable("mailbox_inactive");
    }
    const messageId = outgoingMessageId(row.id, m.address);
    const sent = await withMailbox(db, deps, m, sealed, async (client) => {
      if (row.attemptedAt) {
        const id = await client.findSent(row.id, messageId);
        if (id) return { id, refused: [] };
        // Asked for again by the writer after that attempt: they know it may go twice
        // (the reason they were shown stays on the row until an attempt takes it).
        if (smtp && row.errorCode === null) throw new Unsendable(UNCONFIRMED);
      }
      const mail = await compose(db, ctx, deps, client, row, m, messageId);
      unsent = false;
      return client.send(mail);
    });
    await markSent(db, ctx, row, sent, now);
    return { outcome: "sent", mailboxId: m.id };
  } catch (error) {
    const code = error instanceof Unsendable ? error.code : gatewayErrorCode(error);
    const final = error instanceof Unsendable || (code !== null && FATAL.has(code));
    // SMTP tells a message that was not taken from one whose answer was lost.
    if (unsent || (smtp && code !== null && code !== UNCONFIRMED)) {
      await q.releaseOutgoing(db, row, now);
    }
    if (!final && !options.lastAttempt) throw error;
    // It must not read as "not sent" when this attempt, or one before it, may have sent it.
    const doubt =
      smtp && (unsent ? row.attemptedAt !== null : code === null || code === UNCONFIRMED);
    // A writer who already knew of the doubt sees what stopped the new attempt.
    const known = error instanceof Unsendable && row.errorCode !== null;
    const shown = doubt && !known ? UNCONFIRMED : (code ?? "unavailable");
    await markFailed(db, ctx, row, shown);
    // Nobody expected this one: the job fails too, so it reaches the log.
    if (code === null) throw error;
    return { outcome: "failed", code: shown };
  }
}

async function compose(
  db: Db,
  ctx: ActorContext,
  deps: SendDeps,
  client: MailClient,
  row: q.OutgoingRow,
  m: mq.MailboxRow,
  messageId: string,
): Promise<OutgoingMail> {
  const kind = row.kind as OutgoingKind;
  const source = row.sourceMessageId ? await q.selectMessage(db, row.sourceMessageId) : null;
  // A forward without its message is not what the writer sent; a reply still stands on its own.
  if (kind === "forward" && !source) throw new Unsendable("source_gone");
  const reply = kind === "reply" || kind === "reply_all";
  const headers = source && reply ? await client.headers(source.gmailId) : {};
  const forwarded =
    source && kind === "forward"
      ? await forwardedParts(db, ctx, deps, source, row.forwardAttachmentIds)
      : [];
  const body = buildBody({
    kind,
    body: row.body,
    signatureHtml: row.signatureHtml,
    signatureText: row.signatureHtml ? htmlToText(row.signatureHtml) : null,
    quote: source ? await quoteOf(db, source) : null,
    inline: new Set(forwarded.flatMap((f) => (f.cid ? [f.cid] : []))),
  });
  const raw = await buildMime(
    {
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
    },
    // Gmail reads the Bcc recipients from the header and removes it before delivery. Over SMTP
    // the envelope names them, and a header would show them to everyone.
    m.provider === "gmail",
  );
  if (raw.length > MAX_MESSAGE_BYTES) throw new Unsendable("too_large");
  const thread = reply && row.threadId ? await tq.selectThread(db, row.threadId) : null;
  return {
    raw,
    from: m.address,
    recipients: [...new Set([...row.toAddresses, ...row.ccAddresses, ...row.bccAddresses])],
    threadId: thread?.gmailThreadId,
  };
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

type ForwardRow = Awaited<ReturnType<typeof tq.selectAttachments>>[number];

/** The pictures shown inside the forwarded text and the attachments the writer chose. */
async function forwardRows(db: Db, source: SourceRow, chosen: readonly string[]) {
  return (await tq.selectAttachments(db, [source.id])).flatMap((a) => {
    const inline =
      a.contentId !== null &&
      a.mimeType.startsWith("image/") &&
      (source.bodyHtml?.includes(cidAttribute(a.contentId)) ?? false);
    return inline || chosen.includes(a.id) ? [{ ...a, inline }] : [];
  });
}

/**
 * The files a forward takes along. Like an uploaded file, each one is stored
 * and scanned first: what may not be opened here is not sent to others either.
 * A chosen file that can't go stops the message; a picture just stays out.
 */
async function forwardedParts(
  db: Db,
  ctx: ActorContext,
  deps: SendDeps,
  source: SourceRow,
  chosen: readonly string[],
): Promise<MimeInput["attachments"]> {
  const remote = (await forwardRows(db, source, chosen)).filter((r) => r.state === "remote");
  if (remote.length > 0) {
    const attachmentIds = remote.map((r) => r.id);
    const fetched = await runFetchAttachments(db, ctx, deps, {
      messageId: source.id,
      attachmentIds,
    });
    if (fetched.outcome === "refused") throw new Unsendable("invalid_grant");
  }
  const rows = await forwardRows(db, source, chosen);
  if (chosen.some((id) => !rows.some((r) => r.id === id))) throw new Unsendable("source_gone");
  const out: { filename: string; content: Buffer; contentType: string; cid?: string }[] = [];
  for (const r of rows) {
    const content = await scannedBytes(db, ctx, deps, r);
    if (content) {
      out.push({
        filename: r.filename,
        content,
        contentType: r.mimeType,
        ...(r.inline && r.contentId ? { cid: r.contentId } : {}),
      });
    } else if (chosen.includes(r.id)) {
      throw new Unsendable(r.state === "remote" ? "source_gone" : "file_unavailable");
    }
  }
  return out;
}

/** The bytes of a received file that passed the scan; null when it never will. */
async function scannedBytes(
  db: Db,
  ctx: ActorContext,
  deps: SendDeps,
  row: ForwardRow,
): Promise<Buffer | null> {
  const { fileId } = row;
  if (!fileId) return null;
  const owner = { ownerModule: "mail", permission: "mail.connect" } as const;
  let state = await fileState(db, ctx, { fileId }, owner);
  for (let i = 0; state === "pending" && i < SCAN_WAITS; i++) {
    await (deps.wait ?? pause)(SCAN_WAIT_MS);
    state = await fileState(db, ctx, { fileId }, owner);
  }
  if (state === "pending") throw new Error("a forwarded file is still being scanned");
  if (state === "rejected") return null;
  const maxBytes = MAX_MESSAGE_BYTES;
  const f = await readStoredFile(db, ctx, deps.storage, {
    fileId,
    ...owner,
    maxBytes,
    servable: true,
  });
  return Buffer.from(f.bytes);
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
  { id, refused }: { id: string; refused: string[] },
  at: Date,
): Promise<void> {
  await db.transaction(async (tx) => {
    const set = {
      status: "sent" as const,
      gmailId: id,
      sentAt: at,
      errorCode: null,
      refusedAddresses: refused,
    };
    if (!(await q.moveOutgoing(tx, row.id, "queued", set))) return;
    await recordAudit(tx, ctx, {
      action: "mail.message.sent",
      entityType: ENTITY,
      entityId: row.id,
      before: { status: "queued" },
      after: { status: "sent", ...(refused.length > 0 ? { refused: refused.length } : {}) },
    });
    if (refused.length > 0) await tellWriter(tx, ctx, row);
  });
}

type Sent = Pick<q.OutgoingRow, "id" | "requestedBy" | "mailboxId" | "threadId">;

/** The bell of whoever wrote it: not sent, or not to everyone (no address, subject or text). */
async function tellWriter(tx: Tx, ctx: ActorContext, row: Sent): Promise<void> {
  await notifyUsers(tx, ctx, {
    template: "mail.send.failed",
    userIds: [row.requestedBy],
    data: { mailboxId: row.mailboxId, ...(row.threadId ? { threadId: row.threadId } : {}) },
  });
}

/** Records why it was not sent and tells the writer in the bell (no address, subject or text). */
async function markFailed(
  db: Db,
  ctx: ActorContext,
  row: Sent,
  code: string,
  /** Only when no attempt touched it since (the sweep). */
  untouchedSince?: Date,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const set = { status: "failed" as const, errorCode: code };
    if (!(await q.moveOutgoing(tx, row.id, "queued", set, untouchedSince))) return false;
    await recordAudit(tx, ctx, {
      action: "mail.message.failed",
      entityType: ENTITY,
      entityId: row.id,
      before: { status: "queued" },
      after: { status: "failed", errorCode: code },
    });
    await tellWriter(tx, ctx, row);
    return true;
  });
}

/** Worker sweep: a queued message whose job was lost is marked failed, so its writer can retry. */
export async function failStuckOutgoing(
  db: Db,
  ctx: ActorContext,
  now: Date = new Date(),
): Promise<number> {
  authorize(ctx, "mail.connect");
  const before = new Date(now.getTime() - STUCK_MS);
  let failed = 0;
  for (const id of await q.selectStuckOutgoing(db, before)) {
    const row = await q.selectOutgoing(db, id);
    if (!row) continue;
    const m = row.attemptedAt && (await mq.selectMailbox(db, row.mailboxId));
    const code = m && m.provider === "zoho" ? UNCONFIRMED : "unavailable";
    if (await markFailed(db, ctx, row, code, before)) failed += 1;
  }
  return failed;
}
