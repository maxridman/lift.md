"use server";

import { z } from "zod";

import { appMailConnectDeps } from "@/composition";
import { runAction } from "@/modules/identity";
import {
  addInboxMember,
  changeThread,
  disconnectMailbox,
  THREAD_ACTIONS,
  removeInboxMember,
  setMailboxPaused,
  startConnect,
} from "@/modules/mail";
import { getDb } from "@/platform/db";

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

const changeSchema = z.object({ threadId: z.uuid(), action: z.enum(THREAD_ACTIONS) });

/** Read, unread, archive, inbox, trash or restore a thread (applied in Gmail by the worker). */
export async function changeThreadAction(raw: unknown) {
  return runAction(raw, changeSchema, (ctx, i) => changeThread(getDb(), ctx, i), {
    ...MAIL,
    name: "mail.thread.change",
  });
}
