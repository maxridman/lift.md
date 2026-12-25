/**
 * Opening the files that came with a message (ADR-065). The sync leaves them
 * in Gmail; the first time someone opens one, the worker copies it into the
 * file storage, where it is scanned like any received file, and from then on
 * it is served from there through a short-lived URL. Only someone who reads
 * the mailbox reaches its files (404 otherwise): they are not in the generic
 * file route.
 */
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  copyFile,
  fileDownloadUrl,
  fileState,
  type ObjectStorage,
  storeReceivedFile,
  type UploadPolicy,
} from "@/modules/documents";
import { type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";
import { Conflict, DomainError, Forbidden, NotFound } from "@/platform/problem";

import * as q from "../db/attachments";
import * as mq from "../db/mailboxes";
import { MAX_MESSAGE_BYTES } from "../engine/model";
import { gatewayErrorCode } from "../ports";
import { authorizeAny, readableMailbox } from "./access";
import { ATTACHMENTS_REQUESTED } from "./events";
import { secretContext, type WorkerDeps } from "./mailboxes";
import { attachmentParts, partOf } from "./parse-message";

const READ = ["mail.connect", "mail.inbox.read"] as const;
const OWNER = "mail";
/** Attachments of one message are asked for together (its inline pictures). */
const MAX_PER_REQUEST = 50;

/** ready: open it; pending: on its way or being scanned; the rest never open. */
export type AttachmentStatus = "ready" | "pending" | "remote" | "blocked" | "too_large";

const idsSchema = z.object({ attachmentIds: z.array(z.uuid()).min(1).max(MAX_PER_REQUEST) });

function owner(ctx: ActorContext) {
  const permission = READ.find((p) => can(ctx, p));
  if (!permission) throw new Forbidden(READ.join("|"));
  return { ownerModule: OWNER, permission };
}

/** The attachments, all of one message whose mailbox this user reads; else 404. */
async function readable(db: DbExecutor, ctx: ActorContext, ids: readonly string[]) {
  const unique = [...new Set(ids)];
  const rows = await q.selectAttachmentsWithMail(db, unique);
  const first = rows[0];
  if (!first || rows.length !== unique.length) throw new NotFound();
  if (rows.some((r) => r.messageId !== first.messageId)) throw new NotFound();
  const mailbox = await readableMailbox(db, ctx, first.mailboxId);
  return { rows, first, mailbox };
}

async function statusOf(
  db: DbExecutor,
  ctx: ActorContext,
  row: q.AttachmentWithMail,
): Promise<AttachmentStatus> {
  if (row.fileId) {
    const state = await fileState(db, ctx, { fileId: row.fileId }, owner(ctx));
    // Found infected after it was stored: it never opens.
    return state === "rejected" ? "blocked" : state;
  }
  return row.state === "too_large" || row.state === "blocked" ? row.state : "remote";
}

type Statuses = Record<string, AttachmentStatus>;

/** What each attachment of a message can do now (the screen asks while it waits). */
export async function attachmentStatuses(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof idsSchema>,
): Promise<Statuses> {
  authorizeAny(ctx, ...READ);
  const { rows } = await readable(db, ctx, idsSchema.parse(input).attachmentIds);
  const out: Statuses = {};
  for (const row of rows) out[row.id] = await statusOf(db, ctx, row);
  return out;
}

/** Asks the worker for the attachments still in Gmail; answers each one's status. */
export async function requestAttachments(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof idsSchema>,
): Promise<Statuses> {
  authorizeAny(ctx, ...READ);
  const { attachmentIds } = idsSchema.parse(input);
  return db.transaction(async (tx) => {
    const { rows, first, mailbox } = await readable(tx, ctx, attachmentIds);
    const out: Statuses = {};
    for (const row of rows) out[row.id] = await statusOf(tx, ctx, row);
    const wanted = rows.filter((r) => out[r.id] === "remote").map((r) => r.id);
    if (wanted.length === 0) return out;
    if (mailbox.status !== "active" && mailbox.status !== "paused") {
      throw new Conflict("mailbox_inactive");
    }
    await recordAudit(tx, ctx, {
      action: "mail.attachment.open",
      entityType: "mail_thread",
      entityId: first.threadId,
      before: null,
      after: { attachments: wanted.length },
    });
    await emit(tx, ctx, {
      type: ATTACHMENTS_REQUESTED,
      aggregateType: "mail_message",
      aggregateId: first.messageId,
      payload: { messageId: first.messageId, attachmentIds: wanted },
    });
    for (const id of wanted) out[id] = "pending";
    return out;
  });
}

const idSchema = z.object({ attachmentId: z.uuid() });

/** A 10-minute URL of an attachment that is ready; a PDF opens in place with `preview`. */
export async function attachmentDownload(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: z.input<typeof idSchema>,
  options: { preview?: boolean } = {},
): Promise<{ url: string }> {
  authorizeAny(ctx, ...READ);
  const { first } = await readable(db, ctx, [idSchema.parse(input).attachmentId]);
  if (!first.fileId) throw new NotFound();
  const { url } = await fileDownloadUrl(
    db,
    ctx,
    storage,
    { fileId: first.fileId },
    { [OWNER]: READ },
    options,
  );
  return { url };
}

/** Copies a ready attachment into another module as the user's own file ("Save to Files"). */
export async function copyAttachment(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: z.input<typeof idSchema>,
  to: UploadPolicy,
): Promise<{ fileId: string }> {
  authorizeAny(ctx, ...READ);
  const { first } = await readable(db, ctx, [idSchema.parse(input).attachmentId]);
  if (!first.fileId) throw new NotFound();
  return copyFile(db, ctx, storage, { fileId: first.fileId }, owner(ctx), to);
}

export type FetchOutcome = { outcome: "skipped" | "refused" | "fetched"; stored: number };

const fetchPayload = z.object({
  messageId: z.uuid(),
  attachmentIds: z.array(z.uuid()).min(1).max(MAX_PER_REQUEST),
});

/**
 * Worker (`mail.fetch-attachments`): reads the message from Gmail once and
 * stores the asked parts. A program, or a part that holds nothing, is marked
 * blocked. Running it again finds nothing left to do; a transient failure
 * throws so the queue retries.
 */
export async function runFetchAttachments(
  db: Db,
  ctx: ActorContext,
  deps: Pick<WorkerDeps, "box" | "gateway"> & { storage: ObjectStorage },
  payload: unknown,
): Promise<FetchOutcome> {
  authorize(ctx, "mail.connect");
  const data = fetchPayload.parse(payload);
  const rows = (await q.selectAttachmentsWithMail(db, data.attachmentIds)).filter(
    (r) => r.messageId === data.messageId && r.state === "remote",
  );
  const first = rows[0];
  if (!first) return { outcome: "skipped", stored: 0 };
  const m = await mq.selectMailbox(db, first.mailboxId);
  const sealed = m && (await mq.selectSecret(db, m.id));
  if (!sealed || (m.status !== "active" && m.status !== "paused")) {
    return { outcome: "skipped", stored: 0 };
  }
  let raw: Buffer;
  try {
    const client = deps.gateway.forMailbox(deps.box.open(sealed, secretContext(m.id)));
    raw = (await client.getRaw(first.gmailMessageId)).raw;
  } catch (error) {
    const code = gatewayErrorCode(error);
    if (code === "not_found") return { outcome: "skipped", stored: 0 };
    if (code === "invalid_grant" || code === "refused") return { outcome: "refused", stored: 0 };
    throw error;
  }
  const wanted = rows.map((r) => ({ row: r, part: partOf(r.gmailAttachmentId) }));
  const parts = await attachmentParts(
    raw,
    wanted.flatMap((w) => (w.part === null ? [] : [w.part])),
  );
  let stored = 0;
  for (const { row, part } of wanted) {
    const bytes = part === null ? undefined : parts.get(part);
    const fileId = bytes ? await store(db, ctx, deps.storage, row.filename, bytes) : null;
    const settled = await q.settleAttachment(
      db,
      row.id,
      fileId ? { state: "stored", fileId } : { state: "blocked" },
    );
    if (settled && fileId) stored += 1;
  }
  return { outcome: "fetched", stored };
}

/** The stored file's id, or null when the file may not be kept (a program, or nothing in it). */
async function store(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  originalName: string,
  bytes: Buffer,
): Promise<string | null> {
  try {
    const { fileId } = await storeReceivedFile(db, ctx, storage, {
      ownerModule: OWNER,
      permission: "mail.connect",
      originalName,
      bytes,
      maxBytes: MAX_MESSAGE_BYTES,
    });
    return fileId;
  } catch (error) {
    if (error instanceof DomainError && error.status < 500) return null;
    throw error;
  }
}
