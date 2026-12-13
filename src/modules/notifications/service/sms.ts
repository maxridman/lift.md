import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, actingUser, authorize } from "@/platform/actor";
import { openCredential, readCredentialMeta, writeCredential } from "@/platform/credentials";
import type { SecretBox } from "@/platform/crypto";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { Conflict } from "@/platform/problem";

import type { SmsCredentials } from "../ports";

/**
 * The sms.md account (Phase 5, ADR-069): an admin enters the API token and the
 * sender name registered with the operators under Admin, SMS. The token is
 * sealed in platform.integration_credential and never shown again or written
 * to the audit log. Until it is saved, nobody can choose SMS for sign-in codes.
 */
export const SMS_PROVIDER = "smsmd";
import { smsSettingsSchema } from "../schemas";

export { smsSettingsSchema };

const MANAGE = "admin.integrations.manage" as const;

export interface SmsSettings {
  configured: boolean;
  sender: string | null;
  updatedAt: Date | null;
}

export async function getSmsSettings(db: DbExecutor, ctx: ActorContext): Promise<SmsSettings> {
  authorize(ctx, MANAGE);
  const row = await readCredentialMeta(db, SMS_PROVIDER);
  return {
    configured: row !== null,
    sender: typeof row?.meta.sender === "string" ? row.meta.sender : null,
    updatedAt: row?.rotatedAt ?? null,
  };
}

/** Saves the account; an empty token keeps the stored one. */
export async function saveSmsSettings(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof smsSettingsSchema>,
  deps: { box: SecretBox; now?: () => Date },
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = smsSettingsSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const now = (deps.now ?? (() => new Date()))();
  await db.transaction(async (tx) => {
    const before = await readCredentialMeta(tx, SMS_PROVIDER);
    if (!before && !data.token) throw new Conflict("sms_token_required");
    await writeCredential(tx, deps.box, {
      provider: SMS_PROVIDER,
      secret: data.token ?? null,
      meta: { sender: data.sender },
      by,
      at: now,
    });
    await recordAudit(tx, ctx, {
      action: "admin.integrations.save",
      entityType: "integration_credential",
      entityId: SMS_PROVIDER,
      before: before ? { sender: String(before.meta.sender ?? "") } : null,
      after: { sender: data.sender, tokenChanged: !!data.token },
    });
  });
}

/**
 * Whether SMS codes can be sent at all (an account is saved). No permission:
 * a yes or no that identity asks inside its own checked flows; nothing about
 * the account is returned.
 */
export async function smsAvailable(db: DbExecutor): Promise<boolean> {
  return (await readCredentialMeta(db, SMS_PROVIDER)) !== null;
}

/** For the worker only (delivery.ts): the opened token and the sender name. */
export async function openSmsCredentials(
  db: DbExecutor,
  box: SecretBox,
): Promise<SmsCredentials | null> {
  const stored = await openCredential(db, box, SMS_PROVIDER);
  if (!stored || typeof stored.meta.sender !== "string") return null;
  return { token: stored.secret, sender: stored.meta.sender };
}
