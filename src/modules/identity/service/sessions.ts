import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { forgetPushDevices } from "@/modules/notifications";
import { type ActorContext, authorize, can } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import { GLOBAL_ADMIN } from "../catalog";
import {
  deleteUserSession,
  holdSessionRow,
  selectStaffUser,
  selectUserSessions,
} from "../db/admin";
import {
  checkSession,
  SESSION_CLASSES,
  type SessionClass,
  sessionPolicy,
} from "../engine/session-policy";
import { deviceName } from "../engine/user-agent";
import { endSessionSchema, userIdSchema } from "../schemas";

const MANAGE = "identity.user.manage";
const MANAGE_ROLES = "identity.role.manage";
const CLASSES: ReadonlySet<string> = new Set(SESSION_CLASSES);

/** One signed-in device of a user, as the user page lists it (Max 2026-12-29). */
export interface ActiveSession {
  id: string;
  browser: string | null;
  os: string | null;
  viaTelegram: boolean;
  ipAddress: string | null;
  signedInAt: Date;
  lastSeenAt: Date;
  /** When it ends if nothing else happens: its end, or sooner after idle time. */
  endsAt: Date;
  /** The session the asking admin is using right now. */
  current: boolean;
}

/**
 * A user's sessions that still hold, newest activity first. Sessions past
 * their end or idle limit are left out (the next request would end them).
 */
export async function listUserSessions(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof userIdSchema>,
  now: Date = new Date(),
): Promise<ActiveSession[]> {
  authorize(ctx, MANAGE);
  const { userId } = userIdSchema.parse(input);
  const rows = await selectUserSessions(db, userId, now);
  const own = ctx.kind === "user" ? ctx.sessionId : undefined;
  return rows.flatMap((row) => {
    if (!CLASSES.has(row.sessionClass)) return [];
    const sessionClass = row.sessionClass as SessionClass;
    const origin = row.origin === "telegram" ? "telegram" : "password";
    const held = { expiresAt: row.expiresAt, lastSeenAt: row.lastSeenAt, remember: row.remember };
    if (checkSession(sessionClass, held, now, origin).kind !== "active") return [];
    const { idleMs } = sessionPolicy(sessionClass, origin, row.remember);
    const idleEnd = idleMs === null ? Infinity : row.lastSeenAt.getTime() + idleMs;
    const device = deviceName(row.userAgent);
    return [
      {
        id: row.id,
        browser: device.browser,
        os: device.os,
        viaTelegram: origin === "telegram",
        ipAddress: row.ipAddress,
        signedInAt: row.createdAt,
        lastSeenAt: row.lastSeenAt,
        endsAt: new Date(Math.min(row.expiresAt.getTime(), idleEnd)),
        current: row.id === own,
      },
    ];
  });
}

/** Whether the actor may end the user's sessions: a Global Admin's need identity.role.manage. */
export function canEndSessions(ctx: ActorContext, targetRole: string): boolean {
  authorize(ctx, MANAGE);
  return targetRole !== GLOBAL_ADMIN || can(ctx, MANAGE_ROLES);
}

/**
 * An admin ends one session of a user: that device is signed out on its next
 * request. Trusted devices stay; "Sign out everywhere" is the broader tool.
 * The session the admin is using can't be ended here (they would sign out
 * mid-click); the user menu's Sign out does that.
 */
export async function endUserSession(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof endSessionSchema>,
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = endSessionSchema.parse(input);
  if (ctx.kind === "user" && ctx.sessionId === data.sessionId) {
    throw new Conflict("current_session");
  }
  await db.transaction(async (tx) => {
    const target = await selectStaffUser(tx, data.userId, true);
    if (!target) throw new NotFound();
    if (target.role === GLOBAL_ADMIN && !can(ctx, MANAGE_ROLES)) throw new Conflict("role_locked");
    if (!(await deleteUserSession(tx, data.userId, data.sessionId))) throw new NotFound();
    await forgetPushDevices(tx, { userId: data.userId, sessionId: data.sessionId });
    await recordAudit(tx, ctx, {
      action: "identity.session.ended",
      entityType: "user",
      entityId: data.userId,
      after: { sessionId: data.sessionId },
    });
  });
}

/**
 * For another module, in its own authorized change: false when the session
 * has been ended; else it can't end before the caller's transaction does.
 */
export function holdSession(tx: DbExecutor, sessionId: string): Promise<boolean> {
  return holdSessionRow(tx, sessionId);
}
