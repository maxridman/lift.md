import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import { selectPermissionHolders, selectStaff } from "../db/holders";

/**
 * Ids of the active users who hold `permission` (for notifications, M2
 * phase 9). The caller must hold the permission itself, so a module can
 * only reach the people who share a right it already has.
 */
export async function listPermissionHolders(
  db: DbExecutor,
  ctx: ActorContext,
  input: { permission: PermissionCode },
  deps: { now?: () => Date } = {},
): Promise<string[]> {
  authorize(ctx, input.permission);
  return selectPermissionHolders(db, input.permission, (deps.now ?? (() => new Date()))());
}

/**
 * Active staff who hold `permission`, with name and role (M4, ADR-058): the
 * people a task can be assigned to, and names for project history. The
 * caller must hold the permission itself, as with listPermissionHolders.
 */
export async function listStaff(
  db: DbExecutor,
  ctx: ActorContext,
  input: { permission: PermissionCode },
  deps: { now?: () => Date } = {},
): Promise<{ id: string; name: string; roleCode: string }[]> {
  authorize(ctx, input.permission);
  return selectStaff(db, input.permission, (deps.now ?? (() => new Date()))());
}
