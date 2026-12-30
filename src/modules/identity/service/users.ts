import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { forgetPushDevices } from "@/modules/notifications";
import {
  type ActorContext,
  authorize,
  can,
  PERMISSION_CODES,
  type PermissionCode,
  type RoleCode,
} from "@/platform/actor";
import type { SecretBox } from "@/platform/crypto";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { endOfDayInChisinau, todayInChisinau } from "@/platform/dates";
import { emit } from "@/platform/outbox";
import { Conflict, Forbidden, NotFound, ValidationFailed } from "@/platform/problem";

import type { Auth } from "../auth/config";
import { issueResetPasswordLink, issueSetPasswordLink } from "../auth/set-password";
import {
  GLOBAL_ADMIN,
  isExplicitOnly,
  isRoleManagerGrant,
  roleDefaults,
  SENSITIVE_PERMISSIONS,
} from "../catalog";
import { selectRolePermissions } from "../db/actor";
import {
  countGlobalAdmins,
  countUserManagers,
  deleteOverride,
  deleteUserSessions,
  lockUserManagers,
  selectOverride,
  selectOverrideDetails,
  selectStaffUser,
  selectStaffUsers,
  updateUserFields,
  upsertOverride,
  type UserRow,
} from "../db/admin";
import { deleteUserVerifications } from "../db/two-factor";
import {
  insertUser,
  selectActiveUserEmail,
  selectUserCreatedAt,
  selectUserNames,
} from "../db/users";
import {
  effectivePermissions,
  globalAdminPermissions,
  type PermissionOverride,
} from "../engine/effective";
import {
  createUserSchema,
  deactivateSchema,
  overrideSchema,
  removeOverrideSchema,
  setRoleSchema,
  updateUserSchema,
  userIdSchema,
} from "../schemas";

/**
 * User administration (docs/SECURITY.md sections 1 and 2; M1 phase 6). Every
 * function needs `identity.user.manage`. Rules:
 * - a new user gets a set-password email (24 h link), never a password;
 * - at least one active user must keep `identity.user.manage` for good
 *   (role default or a grant without expiry): a role change, revoke,
 *   removed grant or deactivation that would leave none is refused with
 *   `last_admin`;
 * - nobody changes their own role or grants themselves a permission (a
 *   second manager does it); revoking one's own permission is allowed;
 * - nobody changes their own sign-in email, and only a role manager changes
 *   that of a Global Admin or a payroll holder: whoever owns the mailbox can
 *   reset the password;
 * - a grant or revoke may carry a reason (optional, Max 2026-12-12; kept on
 *   the row and in the audit);
 *   an expiry must be in the future;
 * - deactivation ends the user's sessions at once.
 */
const MANAGE = "identity.user.manage" satisfies PermissionCode;

export interface UserListItem {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  /** The profile photo's address, or null (ADR-120). */
  image: string | null;
  role: RoleCode;
  locale: "ro" | "ru" | "en";
  status: "active" | "invited" | "deactivated";
  createdAt: Date;
}

export interface UserDetail extends UserListItem {
  roleDefaults: PermissionCode[];
  overrides: {
    permission: PermissionCode;
    effect: "grant" | "revoke";
    reason: string | null;
    expiresAt: Date | null;
    /** The last Chișinău day it applies ("YYYY-MM-DD"), for display. */
    lastDay: string | null;
    active: boolean;
    createdAt: Date;
    createdByName: string | null;
  }[];
  effective: PermissionCode[];
}

interface Deps {
  now?: () => Date;
}
interface LinkDeps extends Deps {
  box: SecretBox;
  appUrl: string;
}

const KNOWN = new Set<string>(PERMISSION_CODES);

function toItem(row: UserRow): UserListItem {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phoneNumber: row.phoneNumber,
    image: row.image,
    role: row.role as RoleCode,
    locale: row.locale as UserListItem["locale"],
    status: row.deactivatedAt ? "deactivated" : row.hasPassword ? "active" : "invited",
    createdAt: row.createdAt,
  };
}

/** Grants and revokes are written by a person: the row records who. */
function actingUserId(ctx: ActorContext): string {
  if (ctx.kind === "user") return ctx.userId;
  if (ctx.onBehalfOf) return ctx.onBehalfOf;
  throw new Forbidden(MANAGE);
}

function uniqueConflict(error: unknown): Conflict | undefined {
  let cause: unknown = error;
  for (let depth = 0; depth < 4 && cause && typeof cause === "object"; depth += 1) {
    const { code, constraint } = cause as { code?: string; constraint?: string };
    if (code === "23503" && constraint === "user_role_code_role_code_fk") {
      return new Conflict("unknown_role", [{ path: "role", code: "unknown_role" }]);
    }
    if (code === "23505") {
      if (constraint === "user_email_unique") {
        return new Conflict("email_taken", [{ path: "email", code: "email_taken" }]);
      }
      if (constraint === "user_phone_number_unique") {
        return new Conflict("phone_taken", [{ path: "phoneNumber", code: "phone_taken" }]);
      }
    }
    cause = (cause as { cause?: unknown }).cause;
  }
  return undefined;
}

/** Nobody changes their own access, in person or through a job on their behalf. */
function refuseSelf(ctx: ActorContext, userId: string): void {
  const self = ctx.kind === "user" ? ctx.userId : ctx.onBehalfOf;
  if (self === userId) throw new Conflict("self_change");
}

const MANAGE_ROLES = "identity.role.manage" satisfies PermissionCode;

/**
 * The Global Admin role and role management are only for those who manage
 * roles (ADR-045): a plain user manager can't give, take, deactivate,
 * reactivate or override a Global Admin, nor grant `identity.role.manage`.
 */
function guardGlobalAdmin(ctx: ActorContext, ...roles: (string | undefined)[]): void {
  if (roles.includes(GLOBAL_ADMIN) && !can(ctx, MANAGE_ROLES)) throw new Conflict("role_locked");
}

/**
 * Who may change a user's sign-in email. The new mailbox receives password
 * resets and sign-in codes, so the change hands over the account: a plain
 * user manager can't do it to someone holding access they couldn't grant
 * (role management, explicit-only permissions).
 */
async function guardEmailChange(
  tx: Db,
  ctx: ActorContext,
  target: UserRow,
  now: Date,
): Promise<void> {
  const refuse = (code: string) => new Conflict(code, [{ path: "email", code }]);
  if (isSelf(ctx, target.id)) throw refuse("self_email");
  if (await holdsMoreThan(tx, ctx, target, now)) throw refuse("email_locked");
}

function isSelf(ctx: ActorContext, userId: string): boolean {
  return (ctx.kind === "user" ? ctx.userId : ctx.onBehalfOf) === userId;
}

/** The target holds access a plain user manager couldn't grant, and the actor is one. */
async function holdsMoreThan(
  tx: Db,
  ctx: ActorContext,
  target: UserRow,
  now: Date,
): Promise<boolean> {
  if (can(ctx, MANAGE_ROLES)) return false;
  const { effective } = await getUser(tx, ctx, target.id, { now: () => now });
  return (
    target.role === GLOBAL_ADMIN ||
    effective.some((code) => isRoleManagerGrant(code) || isExplicitOnly(code))
  );
}

async function assertGlobalAdminRemains(tx: Db): Promise<void> {
  if ((await countGlobalAdmins(tx)) === 0) throw new Conflict("last_admin");
}

async function assertManagersRemain(tx: Db, now: Date): Promise<void> {
  if ((await countUserManagers(tx, now)) === 0) throw new Conflict("last_admin");
}

export async function listUsers(db: Db, ctx: ActorContext): Promise<UserListItem[]> {
  authorize(ctx, MANAGE);
  return (await selectStaffUsers(db)).map(toItem);
}

export async function getUser(
  db: Db,
  ctx: ActorContext,
  userId: string,
  deps: Deps = {},
): Promise<UserDetail> {
  authorize(ctx, MANAGE);
  const { userId: id } = userIdSchema.parse({ userId });
  const row = await selectStaffUser(db, id);
  if (!row) throw new NotFound();
  const now = deps.now?.() ?? new Date();
  const isGlobal = row.role === GLOBAL_ADMIN;
  const [defaults, overrides] = await Promise.all([
    isGlobal ? roleDefaults(GLOBAL_ADMIN) : selectRolePermissions(db, row.role),
    selectOverrideDetails(db, id),
  ]);
  const known = overrides.filter(
    (o) => KNOWN.has(o.permission) && (o.effect === "grant" || o.effect === "revoke"),
  );
  const asOverrides = known.map((o): PermissionOverride => ({
    permission: o.permission as PermissionCode,
    effect: o.effect as "grant" | "revoke",
    expiresAt: o.expiresAt,
  }));
  return {
    ...toItem(row),
    roleDefaults: defaults.filter((c) => KNOWN.has(c) && !isExplicitOnly(c)) as PermissionCode[],
    overrides: known.map((o) => ({
      permission: o.permission as PermissionCode,
      effect: o.effect as "grant" | "revoke",
      reason: o.reason,
      expiresAt: o.expiresAt,
      lastDay: o.expiresAt ? todayInChisinau(new Date(o.expiresAt.getTime() - 1)) : null,
      active: o.expiresAt === null || o.expiresAt > now,
      createdAt: o.createdAt,
      createdByName: o.createdByName,
    })),
    effective: [
      ...(isGlobal
        ? globalAdminPermissions(asOverrides, now)
        : effectivePermissions(defaults, asOverrides, now)),
    ].sort(),
  };
}

export async function createUser(
  db: Db,
  auth: Auth,
  ctx: ActorContext,
  input: z.input<typeof createUserSchema>,
  deps: LinkDeps,
): Promise<{ userId: string }> {
  authorize(ctx, MANAGE);
  const data = createUserSchema.parse(input);
  guardGlobalAdmin(ctx, data.role);
  const id = newId();
  try {
    await db.transaction(async (tx) => {
      await insertUser(tx, {
        id,
        name: data.name,
        email: data.email,
        roleCode: data.role,
        locale: data.locale,
      });
      if (data.phoneNumber) await updateUserFields(tx, id, { phoneNumber: data.phoneNumber });
      await recordAudit(tx, ctx, {
        action: "identity.user.create",
        entityType: "user",
        entityId: id,
        after: { role: data.role, locale: data.locale, phone: Boolean(data.phoneNumber) },
      });
      await emit(tx, ctx, {
        type: "identity.user.created.v1",
        aggregateType: "user",
        aggregateId: id,
        payload: { userId: id, role: data.role },
      });
    });
  } catch (error) {
    throw uniqueConflict(error) ?? error;
  }
  await issueSetPasswordLink(
    auth,
    db,
    ctx,
    { userId: id, email: data.email, locale: data.locale, phone: data.phoneNumber },
    { box: deps.box, appUrl: deps.appUrl },
  );
  return { userId: id };
}

/**
 * Name, sign-in email, phone and language. A new email voids whatever was sent
 * to the old one (password links, a sign-in waiting for its code) and the
 * trusted devices, so the next sign-in proves the new mailbox; open sessions
 * stay. An invited user gets a fresh set-password link at the new address.
 */
export async function updateUser(
  db: Db,
  auth: Auth,
  ctx: ActorContext,
  input: z.input<typeof updateUserSchema>,
  deps: LinkDeps,
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = updateUserSchema.parse(input);
  let linkTo: string | undefined;
  try {
    await db.transaction(async (tx) => {
      const before = await selectStaffUser(tx, data.userId, true);
      if (!before) throw new NotFound();
      const email = data.email ?? before.email;
      const emailChanged = email !== before.email;
      const phoneChanged = (before.phoneNumber ?? null) !== (data.phoneNumber ?? null);
      const now = deps.now?.() ?? new Date();
      if (emailChanged) await guardEmailChange(tx, ctx, before, now);
      // Password links also go by SMS, and using one confirms the phone (ADR-069), so
      // another user's number is guarded like their email.
      if (phoneChanged && !isSelf(ctx, before.id) && (await holdsMoreThan(tx, ctx, before, now))) {
        throw new Conflict("phone_locked", [{ path: "phoneNumber", code: "phone_locked" }]);
      }
      // A new email or number voids whatever went to the old one (a mistyped phone
      // must not keep a working link); an invited user gets fresh links.
      if (emailChanged || phoneChanged) {
        await deleteUserVerifications(tx, data.userId);
        if (!before.hasPassword && !before.deactivatedAt) linkTo = email;
      }
      await updateUserFields(tx, data.userId, {
        name: data.name,
        email,
        phoneNumber: data.phoneNumber,
        locale: data.locale,
      });
      await recordAudit(tx, ctx, {
        action: "identity.user.update",
        entityType: "user",
        entityId: data.userId,
        // The email and phone number themselves stay out of the permanent audit log.
        before: { name: before.name, phone: Boolean(before.phoneNumber), locale: before.locale },
        after: {
          name: data.name,
          emailChanged,
          phone: Boolean(data.phoneNumber),
          phoneChanged: before.phoneNumber !== data.phoneNumber,
          locale: data.locale,
        },
      });
    });
  } catch (error) {
    throw uniqueConflict(error) ?? error;
  }
  if (!linkTo) return;
  await issueSetPasswordLink(
    auth,
    db,
    ctx,
    { userId: data.userId, email: linkTo, locale: data.locale, phone: data.phoneNumber },
    { box: deps.box, appUrl: deps.appUrl },
  );
}

export async function setUserRole(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setRoleSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = setRoleSchema.parse(input);
  refuseSelf(ctx, data.userId);
  const now = deps.now?.() ?? new Date();
  await db.transaction(async (tx) => {
    await lockUserManagers(tx);
    const before = await selectStaffUser(tx, data.userId, true);
    if (!before) throw new NotFound();
    if (before.role === data.role) return;
    guardGlobalAdmin(ctx, before.role, data.role);
    try {
      await tx.transaction((sp) => updateUserFields(sp, data.userId, { roleCode: data.role }));
    } catch (error) {
      throw uniqueConflict(error) ?? error;
    }
    await assertManagersRemain(tx, now);
    if (before.role === GLOBAL_ADMIN) await assertGlobalAdminRemains(tx);
    await recordAudit(tx, ctx, {
      action: "identity.user.set_role",
      entityType: "user",
      entityId: data.userId,
      before: { role: before.role },
      after: { role: data.role },
    });
    await emit(tx, ctx, {
      type: "identity.permissions.changed.v1",
      aggregateType: "user",
      aggregateId: data.userId,
      payload: { userId: data.userId },
    });
  });
}

export async function setPermissionOverride(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof overrideSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = overrideSchema.parse(input);
  if (data.effect === "grant") refuseSelf(ctx, data.userId);
  if (isRoleManagerGrant(data.permission) && !can(ctx, MANAGE_ROLES)) {
    throw new Conflict(data.permission === MANAGE_ROLES ? "role_locked" : "global_admin_grants");
  }
  const explicitOnly = isExplicitOnly(data.permission);
  // Explicit-only permissions (ADR-061) are granted by a role manager only, to
  // someone else, and taken away by removing the grant, never by a revoke.
  if (explicitOnly && (data.effect === "revoke" || !can(ctx, MANAGE_ROLES))) {
    throw new Conflict("explicit_only");
  }
  const now = deps.now?.() ?? new Date();
  if (data.expiresOn && data.expiresOn < todayInChisinau(now)) {
    throw new ValidationFailed([{ path: "expiresOn", code: "expiry_in_past" }]);
  }
  const expiresAt = data.expiresOn ? endOfDayInChisinau(data.expiresOn) : null;
  const createdBy = actingUserId(ctx);
  await db.transaction(async (tx) => {
    await lockUserManagers(tx);
    const target = await selectStaffUser(tx, data.userId, true);
    if (!target) throw new NotFound();
    // A Global Admin always holds every permission: overrides don't apply
    // (ADR-045), except grants of explicit-only ones (ADR-061).
    if (target.role === GLOBAL_ADMIN && !explicitOnly) throw new Conflict("role_locked");
    const before = await selectOverride(tx, data.userId, data.permission);
    await upsertOverride(tx, {
      userId: data.userId,
      permission: data.permission,
      effect: data.effect,
      reason: data.reason,
      expiresAt,
      createdBy,
      now,
    });
    await assertManagersRemain(tx, now);
    await recordAudit(tx, ctx, {
      action: `identity.permission.${data.effect}`,
      entityType: "user",
      entityId: data.userId,
      reason: data.reason ?? undefined,
      before: before
        ? { effect: before.effect, expiresAt: before.expiresAt?.toISOString() ?? null }
        : null,
      after: {
        permission: data.permission,
        effect: data.effect,
        expiresAt: expiresAt?.toISOString() ?? null,
        sensitive: SENSITIVE_PERMISSIONS.includes(data.permission),
      },
    });
    await emit(tx, ctx, {
      type: "identity.permissions.changed.v1",
      aggregateType: "user",
      aggregateId: data.userId,
      payload: { userId: data.userId },
    });
  });
}

export async function removePermissionOverride(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof removeOverrideSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = removeOverrideSchema.parse(input);
  if (isRoleManagerGrant(data.permission) && !can(ctx, MANAGE_ROLES)) {
    throw new Conflict(data.permission === MANAGE_ROLES ? "role_locked" : "global_admin_grants");
  }
  const now = deps.now?.() ?? new Date();
  await db.transaction(async (tx) => {
    await lockUserManagers(tx);
    const before = await selectOverride(tx, data.userId, data.permission);
    if (!before) throw new NotFound();
    await deleteOverride(tx, data.userId, data.permission);
    await assertManagersRemain(tx, now);
    await recordAudit(tx, ctx, {
      action: "identity.permission.remove",
      entityType: "user",
      entityId: data.userId,
      reason: data.reason ?? undefined,
      before: {
        permission: data.permission,
        effect: before.effect,
        expiresAt: before.expiresAt?.toISOString() ?? null,
      },
    });
    await emit(tx, ctx, {
      type: "identity.permissions.changed.v1",
      aggregateType: "user",
      aggregateId: data.userId,
      payload: { userId: data.userId },
    });
  });
}

export async function deactivateUser(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof deactivateSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = deactivateSchema.parse(input);
  const now = deps.now?.() ?? new Date();
  await db.transaction(async (tx) => {
    await lockUserManagers(tx);
    const before = await selectStaffUser(tx, data.userId, true);
    if (!before) throw new NotFound();
    if (before.deactivatedAt) return;
    guardGlobalAdmin(ctx, before.role);
    await updateUserFields(tx, data.userId, { deactivatedAt: now });
    await assertManagersRemain(tx, now);
    if (before.role === GLOBAL_ADMIN) await assertGlobalAdminRemains(tx);
    const sessions = await deleteUserSessions(tx, data.userId);
    const pushDevices = await forgetPushDevices(tx, { userId: data.userId });
    await recordAudit(tx, ctx, {
      action: "identity.user.deactivate",
      entityType: "user",
      entityId: data.userId,
      reason: data.reason,
      after: {
        sessionsEnded: sessions,
        ...(pushDevices ? { pushDevicesRemoved: pushDevices } : {}),
      },
    });
  });
}

export async function reactivateUser(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof userIdSchema>,
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = userIdSchema.parse(input);
  await db.transaction(async (tx) => {
    const before = await selectStaffUser(tx, data.userId, true);
    if (!before) throw new NotFound();
    if (!before.deactivatedAt) return;
    guardGlobalAdmin(ctx, before.role);
    await updateUserFields(tx, data.userId, { deactivatedAt: null });
    await recordAudit(tx, ctx, {
      action: "identity.user.reactivate",
      entityType: "user",
      entityId: data.userId,
    });
  });
}

/** A fresh set-password link for a user who hasn't set a password yet. */
export async function resendSetPasswordLink(
  db: Db,
  auth: Auth,
  ctx: ActorContext,
  input: z.input<typeof userIdSchema>,
  deps: LinkDeps,
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = userIdSchema.parse(input);
  const target = await db.transaction(async (tx) => {
    const row = await selectStaffUser(tx, data.userId, true);
    if (!row) throw new NotFound();
    if (row.deactivatedAt) throw new Conflict("user_deactivated");
    if (row.hasPassword) throw new Conflict("password_already_set");
    // The SMS link confirms the phone; for access a plain manager can't grant, email only.
    const bySms = !(await holdsMoreThan(tx, ctx, row, deps.now?.() ?? new Date()));
    await recordAudit(tx, ctx, {
      action: "identity.password_link.reissue",
      entityType: "user",
      entityId: row.id,
    });
    return { ...row, phoneNumber: bySms ? row.phoneNumber : null };
  });
  await issueSetPasswordLink(
    auth,
    db,
    ctx,
    {
      userId: target.id,
      email: target.email,
      locale: target.locale as "ro" | "ru" | "en",
      phone: target.phoneNumber,
    },
    { box: deps.box, appUrl: deps.appUrl },
  );
}

/**
 * Emails an active user the "Forgot password?" link, for someone who signs in
 * by phone or can't do it alone. The admin never sees the link; the old
 * password works until the user sets a new one. Same limits as an email change.
 */
export async function sendPasswordReset(
  db: Db,
  auth: Auth,
  ctx: ActorContext,
  input: z.input<typeof userIdSchema>,
  deps: LinkDeps,
): Promise<void> {
  authorize(ctx, MANAGE);
  const data = userIdSchema.parse(input);
  const target = await db.transaction(async (tx) => {
    const row = await selectStaffUser(tx, data.userId, true);
    if (!row) throw new NotFound();
    if (row.deactivatedAt) throw new Conflict("user_deactivated");
    if (!row.hasPassword) throw new Conflict("password_not_set");
    refuseSelf(ctx, row.id);
    if (await holdsMoreThan(tx, ctx, row, deps.now?.() ?? new Date())) {
      throw new Conflict("reset_locked");
    }
    await recordAudit(tx, ctx, {
      action: "identity.password_reset.send",
      entityType: "user",
      entityId: row.id,
    });
    return row;
  });
  await issueResetPasswordLink(
    auth,
    db,
    ctx,
    {
      userId: target.id,
      email: target.email,
      locale: target.locale as "ro" | "ru" | "en",
      phone: target.phoneNumber,
    },
    { box: deps.box, appUrl: deps.appUrl },
  );
}

/**
 * Names of the people in an audit history (`audit.read`: whoever may read the
 * history may see who did what) or of the owners of other people's My Files
 * (`files.private.read_all`), or of external links to shared files
 * (`files.manage`), or of who sent edits of acts (`billing.act_edit.approve`).
 * Leavers included; unknown ids are left out.
 */
export async function userNames(
  db: Db,
  ctx: ActorContext,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const others = ["files.private.read_all", "files.manage", "billing.act_edit.approve"] as const;
  if (!others.some((permission) => can(ctx, permission))) authorize(ctx, "audit.read");
  const valid = [...new Set(ids)].filter((id) => z.uuid().safeParse(id).success).slice(0, 200);
  return new Map((await selectUserNames(db, valid)).map((u) => [u.id, u.name]));
}

/**
 * When the signed-in user's account was made (News, ADR-100: "What's new"
 * shows only versions that came after a person joined). Only for oneself.
 */
export async function getOwnSince(db: Db, ctx: ActorContext): Promise<Date | null> {
  authorize(ctx, "identity.self.manage");
  if (ctx.kind !== "user") return null;
  return selectUserCreatedAt(db, ctx.userId);
}

/**
 * The signed-in user's own email (M9: a personal mailbox must be the user's own
 * corporate address, ADR-065). Only for oneself; null when not a user session.
 */
export async function getOwnEmail(db: Db, ctx: ActorContext): Promise<string | null> {
  authorize(ctx, "identity.self.manage");
  if (ctx.kind !== "user") return null;
  return selectActiveUserEmail(db, ctx.userId);
}
