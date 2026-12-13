import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  type ActorContext,
  authorize,
  can,
  PERMISSION_CODES,
  type PermissionCode,
} from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, ValidationFailed } from "@/platform/problem";

import { BASE_PERMISSIONS, GLOBAL_ADMIN, isExplicitOnly, SENSITIVE_PERMISSIONS } from "../catalog";
import { countUserManagers, lockUserManagers } from "../db/admin";
import {
  deleteCustomRole,
  insertRole,
  lockRole,
  replaceRolePermissions,
  type RoleRow,
  selectRoles,
  updateRoleRow,
} from "../db/roles";
import type { SessionClass } from "../engine/session-policy";
import { createRoleSchema, roleRefSchema, updateRoleSchema } from "../schemas";

/**
 * Roles as data (ADR-045). The Global Admin (`identity.role.manage`) creates
 * custom roles and edits any role's permissions and sign-in class, except:
 * - the Global Admin role itself, which always holds every permission;
 * - the role the acting user holds (another manager does it, as with grants);
 * - every role keeps the base permissions (own profile, register read);
 * - a change that would leave nobody able to manage users is refused.
 * Built-in roles keep their translated names; custom roles carry ro/ru/en
 * names. Every change is audited and tells listeners permissions changed.
 */
const MANAGE_ROLES = "identity.role.manage" satisfies PermissionCode;
const KNOWN: ReadonlySet<string> = new Set(PERMISSION_CODES);

export interface RoleSummary {
  code: string;
  isBuiltin: boolean;
  /** The Global Admin role: every permission, can't be edited or deleted. */
  locked: boolean;
  sessionClass: SessionClass;
  /** Custom roles only; built-in names come from translations (`roles.<code>`). */
  names: { ro: string; ru: string; en: string } | null;
  permissions: PermissionCode[];
  userCount: number;
}

function toSummary(row: RoleRow): RoleSummary {
  return {
    code: row.code,
    isBuiltin: row.isBuiltin,
    locked: row.code === GLOBAL_ADMIN,
    sessionClass: row.sessionClass as SessionClass,
    names:
      row.isBuiltin || row.nameRo === null || row.nameRu === null || row.nameEn === null
        ? null
        : { ro: row.nameRo, ru: row.nameRu, en: row.nameEn },
    permissions: row.permissions.filter((p) => KNOWN.has(p)) as PermissionCode[],
    userCount: row.userCount,
  };
}

/**
 * The base permissions plus the chosen ones, once each, in catalog order. An
 * explicit-only permission (ADR-061) can't be part of a role.
 */
function withBase(chosen: readonly PermissionCode[]): PermissionCode[] {
  if (chosen.some(isExplicitOnly)) {
    throw new ValidationFailed([{ path: "permissions", code: "explicit_only_in_role" }]);
  }
  const set = new Set<PermissionCode>([...BASE_PERMISSIONS, ...chosen]);
  return PERMISSION_CODES.filter((p) => set.has(p));
}

/** Role list for the user and role admin screens. */
export async function listRoles(db: Db, ctx: ActorContext): Promise<RoleSummary[]> {
  if (!can(ctx, "identity.user.manage")) authorize(ctx, MANAGE_ROLES);
  return (await selectRoles(db)).map(toSummary);
}

export async function getRole(db: Db, ctx: ActorContext, code: string): Promise<RoleSummary> {
  authorize(ctx, MANAGE_ROLES);
  const data = roleRefSchema.parse({ code });
  const [row] = await selectRoles(db, data.code);
  if (!row) throw new NotFound();
  return toSummary(row);
}

/** A code for a new custom role: `custom_` and ten random letters. */
function newRoleCode(): string {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `custom_${Array.from(bytes, (b) => letters[b % 26]).join("")}`;
}

export async function createRole(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createRoleSchema>,
): Promise<string> {
  authorize(ctx, MANAGE_ROLES);
  const data = createRoleSchema.parse(input);
  const code = newRoleCode();
  const permissions = withBase(data.permissions);
  await db.transaction(async (tx) => {
    await insertRole(tx, {
      code,
      sessionClass: data.sessionClass,
      nameRo: data.names.ro,
      nameRu: data.names.ru,
      nameEn: data.names.en,
    });
    await replaceRolePermissions(tx, code, permissions);
    await recordAudit(tx, ctx, {
      action: "identity.role.create",
      entityType: "role",
      entityId: code,
      after: {
        names: data.names,
        sessionClass: data.sessionClass,
        permissions,
        sensitive: permissions.filter((p) => SENSITIVE_PERMISSIONS.includes(p)),
      },
    });
    await emit(tx, ctx, {
      type: "identity.role.changed.v1",
      aggregateType: "role",
      aggregateId: code,
      payload: { roleCode: code },
    });
  });
  return code;
}

export async function updateRole(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateRoleSchema>,
  deps: { now?: () => Date } = {},
): Promise<void> {
  authorize(ctx, MANAGE_ROLES);
  const data = updateRoleSchema.parse(input);
  if (data.code === GLOBAL_ADMIN) throw new Conflict("role_locked");
  if (ctx.kind === "user" && ctx.role === data.code) throw new Conflict("self_change");
  const now = deps.now?.() ?? new Date();
  const permissions = withBase(data.permissions);
  await db.transaction(async (tx) => {
    await lockUserManagers(tx);
    if (!(await lockRole(tx, data.code))) throw new NotFound();
    const [before] = await selectRoles(tx, data.code);
    if (!before) throw new NotFound();
    const names = before.isBuiltin ? undefined : data.names;
    await updateRoleRow(tx, data.code, {
      sessionClass: data.sessionClass,
      ...(names ? { nameRo: names.ro, nameRu: names.ru, nameEn: names.en } : {}),
    });
    await replaceRolePermissions(tx, data.code, permissions);
    if ((await countUserManagers(tx, now)) === 0) throw new Conflict("last_admin");
    const added = permissions.filter((p) => !before.permissions.includes(p));
    const removed = before.permissions.filter(
      (p) => KNOWN.has(p) && !permissions.includes(p as PermissionCode),
    );
    await recordAudit(tx, ctx, {
      action: "identity.role.update",
      entityType: "role",
      entityId: data.code,
      before: {
        sessionClass: before.sessionClass,
        ...(names ? { names: { ro: before.nameRo, ru: before.nameRu, en: before.nameEn } } : {}),
      },
      after: {
        sessionClass: data.sessionClass,
        ...(names ? { names } : {}),
        added,
        removed,
        sensitive: added.filter((p) => SENSITIVE_PERMISSIONS.includes(p)),
      },
    });
    await emit(tx, ctx, {
      type: "identity.role.changed.v1",
      aggregateType: "role",
      aggregateId: data.code,
      payload: { roleCode: data.code },
    });
  });
}

export async function deleteRole(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof roleRefSchema>,
): Promise<void> {
  authorize(ctx, MANAGE_ROLES);
  const data = roleRefSchema.parse(input);
  await db.transaction(async (tx) => {
    await lockUserManagers(tx);
    if (!(await lockRole(tx, data.code))) throw new NotFound();
    const [before] = await selectRoles(tx, data.code);
    if (!before) throw new NotFound();
    if (before.isBuiltin) throw new Conflict("role_builtin");
    if (!(await deleteCustomRole(tx, data.code))) throw new Conflict("role_in_use");
    await recordAudit(tx, ctx, {
      action: "identity.role.delete",
      entityType: "role",
      entityId: data.code,
      before: {
        names: { ro: before.nameRo, ru: before.nameRu, en: before.nameEn },
        sessionClass: before.sessionClass,
        permissions: before.permissions,
      },
    });
    await emit(tx, ctx, {
      type: "identity.role.changed.v1",
      aggregateType: "role",
      aggregateId: data.code,
      payload: { roleCode: data.code },
    });
  });
}

/** The acting user's own role, for showing its name; every signed-in user may read it. */
export async function getOwnRole(
  db: Db,
  ctx: ActorContext,
): Promise<Pick<RoleSummary, "code" | "names"> | null> {
  authorize(ctx, "identity.self.manage");
  if (ctx.kind !== "user") return null;
  const [row] = await selectRoles(db, ctx.role);
  return row ? { code: row.code, names: toSummary(row).names } : null;
}
