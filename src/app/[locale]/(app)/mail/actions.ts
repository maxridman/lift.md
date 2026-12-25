"use server";

import { z } from "zod";

import { appMailConnectDeps, appStorage, staffContacts } from "@/composition";
import { addFiles, allows, listFolder, PRIVATE_FILES, SHARED_FILES } from "@/modules/files";
import { runAction } from "@/modules/identity";
import {
  addInboxMember,
  attachmentStatuses,
  changeThread,
  changeThreadSchema,
  copyAttachment,
  disconnectMailbox,
  discardOutgoing,
  previewSignature,
  previewSignatureSchema,
  removeInboxMember,
  requestAttachments,
  requestOutgoing,
  requestOutgoingSchema,
  retryOutgoing,
  saveSignature,
  saveSignatureSchema,
  setMailboxPaused,
  startConnect,
} from "@/modules/mail";
import { getDb } from "@/platform/db";
import { Forbidden } from "@/platform/problem";

/**
 * Mail account actions (M9, ADR-065). Connecting returns Google's consent URL;
 * the browser goes there and Google sends it back to the OAuth callback.
 * Every service authorizes and audits; these only pick the service.
 */
const MAIL = { revalidate: ["/[locale]/mail", "/[locale]/admin/mail"] } as const;

const connectSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("personal") }),
  z.object({
    kind: z.literal("shared"),
    address: z.email().max(254),
    displayName: z.string().trim().min(1).max(120).optional(),
  }),
]);
const idSchema = z.object({ mailboxId: z.uuid() });
const pauseSchema = idSchema.extend({ paused: z.boolean(), version: z.number().int().min(1) });
const memberSchema = idSchema.extend({ userId: z.uuid() });

export async function connectMailboxAction(raw: unknown) {
  return runAction(
    raw,
    connectSchema,
    async (ctx, i) => {
      const r = await startConnect(getDb(), ctx, appMailConnectDeps(), i);
      return { url: r.url };
    },
    { ...MAIL, name: "mail.connect" },
  );
}

export async function setMailboxPausedAction(raw: unknown) {
  return runAction(
    raw,
    pauseSchema,
    async (ctx, i) => {
      await setMailboxPaused(getDb(), ctx, i);
      return null;
    },
    { ...MAIL, name: "mail.pause" },
  );
}

export async function disconnectMailboxAction(raw: unknown) {
  return runAction(
    raw,
    idSchema,
    async (ctx, i) => {
      await disconnectMailbox(getDb(), ctx, {}, i);
      return null;
    },
    { ...MAIL, name: "mail.disconnect" },
  );
}

export async function addInboxMemberAction(raw: unknown) {
  return runAction(raw, memberSchema, (ctx, i) => addInboxMember(getDb(), ctx, {}, i), {
    ...MAIL,
    name: "mail.member.add",
  });
}

export async function removeInboxMemberAction(raw: unknown) {
  return runAction(raw, memberSchema, (ctx, i) => removeInboxMember(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.member.remove",
  });
}

/** Read, unread, archive, inbox, trash or restore a thread (applied in Gmail by the worker). */
export async function changeThreadAction(raw: unknown) {
  return runAction(raw, changeThreadSchema, (ctx, i) => changeThread(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.thread.change",
  });
}

const attachmentsSchema = z.object({ attachmentIds: z.array(z.uuid()).min(1).max(50) });

/** Asks for attachments still in Gmail; answers what each can do now. */
export async function requestAttachmentsAction(raw: unknown) {
  return runAction(raw, attachmentsSchema, (ctx, i) => requestAttachments(getDb(), ctx, i), {
    name: "mail.attachment.request",
  });
}

export async function attachmentStatusesAction(raw: unknown) {
  return runAction(raw, attachmentsSchema, (ctx, i) => attachmentStatuses(getDb(), ctx, i), {
    name: "mail.attachment.status",
  });
}

const saveAttachmentSchema = z.object({
  attachmentId: z.uuid(),
  /** A shared top folder, or null for My Files. */
  folderId: z.uuid().nullable(),
});

/** "Save to Files": copies a ready attachment to My Files or a shared folder the user writes to. */
export async function saveAttachmentAction(raw: unknown) {
  return runAction(
    raw,
    saveAttachmentSchema,
    async (ctx, { attachmentId, folderId }) => {
      const db = getDb();
      const space = folderId === null ? ("private" as const) : ("shared" as const);
      // Before the copy, so a refused folder leaves no file behind.
      const { level } = await listFolder(db, ctx, { space, folderId });
      if (!allows(level, "write")) throw new Forbidden("files.shared");
      const { fileId } = await copyAttachment(
        db,
        ctx,
        appStorage(),
        { attachmentId },
        folderId === null ? PRIVATE_FILES : SHARED_FILES,
      );
      await addFiles(db, ctx, { space, folderId, fileIds: [fileId] });
      return null;
    },
    { name: "mail.attachment.save" },
  );
}

/** Stores a reply, forward or new message; the worker sends it through Gmail. */
export async function sendMailAction(raw: unknown) {
  return runAction(
    raw,
    requestOutgoingSchema,
    (ctx, i) => requestOutgoing(getDb(), ctx, { contacts: staffContacts }, i),
    { ...MAIL, name: "mail.message.send" },
  );
}

const outgoingSchema = z.object({ outgoingId: z.uuid() });

export async function retryMailAction(raw: unknown) {
  return runAction(raw, outgoingSchema, (ctx, i) => retryOutgoing(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.message.retry",
  });
}

export async function discardMailAction(raw: unknown) {
  return runAction(raw, outgoingSchema, (ctx, i) => discardOutgoing(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.message.discard",
  });
}

export async function saveSignatureAction(raw: unknown) {
  return runAction(raw, saveSignatureSchema, (ctx, i) => saveSignature(getDb(), ctx, i), {
    revalidate: ["/[locale]/admin/mail/signatures"],
    name: "mail.signature.save",
  });
}

export async function previewSignatureAction(raw: unknown) {
  return runAction(raw, previewSignatureSchema, async (ctx, i) => previewSignature(ctx, i), {
    name: "mail.signature.preview",
  });
}
