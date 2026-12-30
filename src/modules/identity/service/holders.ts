import { type ActorContext, authorize, can, type PermissionCode } from "@/platform/actor";
import { Forbidden } from "@/platform/problem";
import type { DbExecutor } from "@/platform/db/transaction";

import { GLOBAL_ADMIN } from "../catalog";
import { selectPermissionHolders, selectStaff } from "../db/holders";
import { selectStaffUsers } from "../db/admin";
import { selectActiveContacts } from "../db/users";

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

/**
 * All active staff, whatever their rights, by name: the people whose format
 * for the voice secretary a Global Admin sets (`secretary.manage`, ADR-123).
 */
export async function listActiveStaff(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<{ id: string; name: string }[]> {
  authorize(ctx, "secretary.manage");
  return (await selectStaffUsers(db))
    .filter((u) => u.deactivatedAt === null)
    .map(({ id, name }) => ({ id, name }));
}

/** Who may list a roster team (ADR-081): readers of both rosters, its manager, and its members. */
const TEAMS = {
  maintenance: {
    member: "roster.maintenance.member",
    readers: ["roster.read", "roster.maintenance.manage", "roster.maintenance.member"],
  },
  installation: {
    member: "roster.installation.member",
    readers: ["roster.read", "roster.installation.manage", "roster.installation.member"],
  },
} as const satisfies Record<string, { member: PermissionCode; readers: readonly PermissionCode[] }>;

/**
 * The people of a roster team (CRM revision 2 PR C, ADR-081): active staff
 * who hold the team's member permission through their role or a grant. The
 * Global Admin holds every permission but is nobody's team member, so that
 * role is left out.
 */
export async function listTeamMembers(
  db: DbExecutor,
  ctx: ActorContext,
  input: { team: keyof typeof TEAMS },
  deps: { now?: () => Date } = {},
): Promise<{ id: string; name: string; roleCode: string }[]> {
  const all = Object.values(TEAMS).flatMap((t) => t.readers);
  if (!all.some((p) => can(ctx, p))) throw new Forbidden("roster.read");
  const team = TEAMS[input.team];
  if (!team?.readers.some((p) => can(ctx, p))) throw new Forbidden(team?.readers[0]);
  const rows = await selectStaff(db, team.member, (deps.now ?? (() => new Date()))());
  return rows.filter((r) => r.roleCode !== GLOBAL_ADMIN);
}

export interface StaffContact {
  id: string;
  name: string;
  email: string;
  phone: string | null;
}

/** The signed-in user's own name, email and phone (their mail signature, ADR-065). */
export async function getOwnContact(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<StaffContact | null> {
  authorize(ctx, "identity.self.manage");
  if (ctx.kind !== "user") return null;
  return (await selectActiveContacts(db, [ctx.userId]))[0] ?? null;
}

/**
 * Contacts of everyone who may connect a mailbox, for the page where a Global
 * Admin sets each address's signature (`mail.signature.manage`, ADR-065).
 */
export async function listMailContacts(
  db: DbExecutor,
  ctx: ActorContext,
  deps: { now?: () => Date } = {},
): Promise<StaffContact[]> {
  authorize(ctx, "mail.signature.manage");
  const now = (deps.now ?? (() => new Date()))();
  return selectActiveContacts(db, await selectPermissionHolders(db, "mail.connect", now));
}
