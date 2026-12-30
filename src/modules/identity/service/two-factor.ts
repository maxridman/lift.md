import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { forgetPushDevices } from "@/modules/notifications";
import { type ActorContext, authorize, can } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import { GLOBAL_ADMIN } from "../catalog";
import { forgetDevicesSchema } from "../schemas";
import { deleteUserSessions, selectStaffUser } from "../db/admin";
import { clearTwoFactorLock, deleteUserVerifications } from "../db/two-factor";

const MANAGE = "identity.user.manage";
const MANAGE_ROLES = "identity.role.manage";

/**
 * An admin makes a user's trusted devices forget them (ADR-068): a lost or
 * shared laptop, or a user locked out after too many wrong codes. Ends the
 * user's sessions, trusted devices, a sign-in waiting for its code and unused
 * password links, and lifts a code lockout. The next sign-in asks for a code.
 * On their own page an admin keeps the session they are using.
 */
export async function forgetTrustedDevices(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof forgetDevicesSchema>,
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = forgetDevicesSchema.parse(input);
  await db.transaction(async (tx) => {
    const target = await selectStaffUser(tx, data.userId, true);
    if (!target) throw new NotFound();
    if (target.role === GLOBAL_ADMIN && !can(ctx, MANAGE_ROLES)) throw new Conflict("role_locked");
    // On one's own page the admin stays signed in on this device (Max 2026-12-29).
    const self = ctx.kind === "user" && ctx.userId === data.userId;
    const keep = self ? ctx.sessionId : undefined;
    const sessions = await deleteUserSessions(tx, data.userId, keep);
    const pushDevices = await forgetPushDevices(tx, {
      userId: data.userId,
      ...(keep ? { keepSession: keep } : {}),
    });
    const verifications = await deleteUserVerifications(tx, data.userId);
    await clearTwoFactorLock(tx, data.userId);
    await recordAudit(tx, ctx, {
      action: "identity.two_factor.devices_forgotten",
      entityType: "user",
      entityId: data.userId,
      reason: data.reason,
      after: {
        sessionsEnded: sessions,
        verificationsRemoved: verifications,
        ...(pushDevices ? { pushDevicesRemoved: pushDevices } : {}),
        ...(keep ? { keptCurrent: true } : {}),
      },
    });
  });
}
