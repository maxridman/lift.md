"use server";

import { z } from "zod";

import { appMailConnectDeps, appStorage, periodLock, staffContacts } from "@/composition";
import { addFiles, allows, listFolder, PRIVATE_FILES, SHARED_FILES } from "@/modules/files";
import { runAction } from "@/modules/identity";
import {
  addInboxMember,
  assignThread,
  assignThreadSchema,
  attachmentStatuses,
  changeThread,
  changeThreadSchema,
  closeThread,
  closeThreadSchema,
  connectZoho,
  connectZohoSchema,
  copyAttachment,
  disconnectMailbox,
  discardOutgoing,
  linkThreadClient,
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
  threadClientSchema,
  unlinkThreadClient,
} from "@/modules/mail";
import { createRequest, createRequestSchema } from "@/modules/procurement";
import { createTask, createTaskSchema, listProjects } from "@/modules/projects";
import { listClients, matchElevators } from "@/modules/register";
import { recordIdlePeriod, recordIdlePeriodSchema } from "@/modules/servicing";
import { type ActorContext, authorize } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { takeSearch } from "@/platform/http/rate-limit";
import { Forbidden, RateLimited } from "@/platform/problem";
import type { LookupOption } from "@/ui";

import { createFromMail } from "./_lib";

/**
 * Mail account actions (M9, ADR-065, ADR-112). Connecting Gmail returns Google's consent URL;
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

/** Takes an app password for a Zoho mailbox; the worker signs in with it. */
export async function connectZohoAction(raw: unknown) {
  return runAction(
    raw,
    connectZohoSchema,
    async (ctx, i) => {
      await connectZoho(getDb(), ctx, appMailConnectDeps(), i);
      return null;
    },
    { ...MAIL, name: "mail.connect-zoho" },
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

/** Read, unread, archive, inbox, trash or restore a thread (applied in the mailbox by the worker). */
export async function changeThreadAction(raw: unknown) {
  return runAction(raw, changeThreadSchema, (ctx, i) => changeThread(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.thread.change",
  });
}

/** Gives a shared inbox's conversation to a member, or back to everyone. */
export async function assignThreadAction(raw: unknown) {
  return runAction(raw, assignThreadSchema, (ctx, i) => assignThread(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.thread.assign",
  });
}

/** Closes or reopens a shared inbox's conversation. */
export async function closeThreadAction(raw: unknown) {
  return runAction(raw, closeThreadSchema, (ctx, i) => closeThread(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.thread.close",
  });
}

export async function linkThreadClientAction(raw: unknown) {
  return runAction(raw, threadClientSchema, (ctx, i) => linkThreadClient(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.thread.linkClient",
  });
}

export async function unlinkThreadClientAction(raw: unknown) {
  return runAction(raw, threadClientSchema, (ctx, i) => unlinkThreadClient(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.thread.unlinkClient",
  });
}

const searchSchema = z.object({ q: z.string().trim().min(1).max(100) });

/** The searches under "Create" and "Link Client" share the global search's limit. */
function limitSearch(ctx: ActorContext) {
  const wait = takeSearch(ctx);
  if (wait > 0) throw new RateLimited(wait);
}

export async function searchMailClientsAction(raw: unknown) {
  return runAction(
    raw,
    searchSchema,
    async (ctx, { q }) => {
      authorize(ctx, "register.read");
      limitSearch(ctx);
      const { items } = await listClients(getDb(), ctx, { q, limit: 8 });
      return items.map((c) => ({ id: c.id, name: c.legalName }));
    },
    { name: "mail.searchClients" },
  );
}

export async function searchMailElevatorsAction(raw: unknown) {
  return runAction(
    raw,
    searchSchema,
    async (ctx, { q }): Promise<LookupOption[]> => {
      authorize(ctx, "register.read");
      limitSearch(ctx);
      const lifts = await matchElevators(getDb(), ctx, { q, limit: 8 });
      return lifts.map((l) => ({
        key: l.id,
        label: `${l.internalCode} · ${l.label}`,
        ...(l.clientName ? { hint: l.clientName } : {}),
        values: { elevatorId: l.id },
      }));
    },
    { name: "mail.searchElevators" },
  );
}

export async function searchMailProjectsAction(raw: unknown) {
  return runAction(
    raw,
    searchSchema,
    async (ctx, { q }): Promise<LookupOption[]> => {
      authorize(ctx, "projects.read");
      limitSearch(ctx);
      // Only projects that still take tasks.
      const projects = await listProjects(getDb(), ctx, { q, open: true, limit: 8 });
      return projects.map((p) => ({
        key: p.id,
        label: `${p.number} · ${p.title}`,
        values: { projectId: p.id, stage: p.currentStage },
      }));
    },
    { name: "mail.searchProjects" },
  );
}

const fromThreadSchema = z.object({ threadId: z.uuid() });

export async function createIdleFromMailAction(raw: unknown) {
  return runAction(
    raw,
    recordIdlePeriodSchema.and(fromThreadSchema),
    (ctx, i, tx) =>
      createFromMail(tx ?? getDb(), ctx, i.threadId, "idle_period", (db) =>
        recordIdlePeriod(db, ctx, i, { periodLock }),
      ),
    {
      revalidate: [...MAIL.revalidate, "/[locale]/servicing", "/[locale]/register/elevators"],
      name: "mail.createIdle",
      idempotency: { scope: "mail.createIdle" },
    },
  );
}

export async function createRequestFromMailAction(raw: unknown) {
  return runAction(
    raw,
    createRequestSchema.and(fromThreadSchema),
    (ctx, i, tx) =>
      createFromMail(tx ?? getDb(), ctx, i.threadId, "purchase_request", (db) =>
        createRequest(db, ctx, i),
      ),
    {
      revalidate: [...MAIL.revalidate, "/[locale]/procurement"],
      name: "mail.createRequest",
      idempotency: { scope: "mail.createRequest" },
    },
  );
}

export async function createTaskFromMailAction(raw: unknown) {
  return runAction(
    raw,
    createTaskSchema.and(fromThreadSchema),
    (ctx, i, tx) =>
      createFromMail(tx ?? getDb(), ctx, i.threadId, "project_task", (db) =>
        createTask(db as ReturnType<typeof getDb>, ctx, i),
      ),
    {
      revalidate: [...MAIL.revalidate, "/[locale]/projects"],
      name: "mail.createTask",
      idempotency: { scope: "mail.createTask" },
    },
  );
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
