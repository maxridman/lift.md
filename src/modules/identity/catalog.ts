import {
  type BuiltinRole,
  PERMISSION_CODES,
  type PermissionCode,
  ROLE_CODES,
} from "@/platform/actor";

import type { SessionClass } from "./engine/session-policy";

/**
 * The permission catalog and role defaults (docs/SECURITY.md section 2).
 * Code is the source of truth for which permissions exist and what each role
 * gets by default; `syncCatalog` writes this into identity.role,
 * identity.permission and identity.role_permission after every migration.
 * Who holds what beyond the defaults lives in user_permission_override.
 * Display names come from next-intl (`roles.<code>`, `permissions.<code>`).
 */
export const SENSITIVE_PERMISSIONS: readonly PermissionCode[] = [
  "identity.user.manage",
  "identity.role.manage",
  "register.building.set_type",
  "register.fee.write",
  "register.billed.direct",
  "billing.act_edit.approve",
  "billing.statement.approve",
  "billing.statement.correct",
  "billing.statement.manual_line",
  "billing.period.reopen",
  "billing.vat_rule.write",
  "bank.read",
  "admin.integrations.manage",
  "sales.offer.approve",
  "sales.milestone.write",
  "procurement.quote.read",
  "procurement.sourcing.settings",
  "procurement.sourcing.use",
  "reporting.overview.read",
  "payroll.read",
  "payroll.write",
  "payroll.approve",
  "mail.inbox.manage",
  "mail.signature.manage",
  "mail.erase",
  "files.manage",
  "files.private.read_all",
  "files.link.create",
  "backups.download",
  "secretary.call",
  "secretary.manage",
];

/**
 * Permissions a user holds only by an explicit grant (ADR-061, amending
 * ADR-045): never a role default, refused in role editing and in
 * identity.role_permission (migration 0050), not in the Global Admin's
 * automatic set, and granted only by a holder of identity.role.manage, never
 * to oneself. Salaries are seen only by the people named for it.
 */
export const EXPLICIT_ONLY_PERMISSIONS: readonly PermissionCode[] = [
  "payroll.read",
  "payroll.write",
  "payroll.approve",
];

export function isExplicitOnly(code: string): boolean {
  return (EXPLICIT_ONLY_PERMISSIONS as readonly string[]).includes(code);
}

/**
 * Permissions only a holder of identity.role.manage (the Global Admin) hands
 * to a person: a plain user manager could otherwise give them to a second
 * account of their own. Role defaults and role editing are guarded already.
 */
const ROLE_MANAGER_GRANTS: readonly PermissionCode[] = [
  "identity.role.manage",
  "files.private.read_all",
];

export function isRoleManagerGrant(code: string): boolean {
  return (ROLE_MANAGER_GRANTS as readonly string[]).includes(code);
}

/** Every staff role gets these. */
const EVERYONE: readonly PermissionCode[] = [
  "identity.self.manage",
  "register.read",
  "help.read",
  "currency.read",
  "news.read",
  "news.propose",
  "suggestions.submit",
];

/**
 * Mail and Files (ADR-065). Office roles may connect their own corporate
 * mailbox, work in the shared inboxes they belong to and use Shared Files;
 * every staff role keeps private files. What a user sees is still decided by
 * ownership, inbox membership and folder rights, not by these alone. Field
 * roles (technician, installation) start without mail.
 */
const OFFICE_TOOLS: readonly PermissionCode[] = [
  "mail.connect",
  "mail.client.read",
  "mail.inbox.read",
  "mail.inbox.work",
  "files.shared",
  "files.link.create",
  // Contract files (ADR-101): office roles read them; field roles see only their assigned lifts.
  "register.contract.files.read",
];
const FIELD_ROLES: readonly BuiltinRole[] = ["technician", "installation"];
/** Office roles that see both rosters (ADR-081). */
const ROSTER_READERS = "roster.read" satisfies PermissionCode;
/** Every staff role keeps private files and sees the elevator map (ADR-071). */
const STAFF_TOOLS: readonly PermissionCode[] = [
  "files.private",
  "register.map.read",
  // General tasks (ADR-076): everyone gives and closes their own; tasks.manage stays Global Admin's.
  "tasks.work",
];

/**
 * Starting permissions of every built-in role but the Global Admin, which
 * always holds every permission (ADR-043, ADR-045). Once written, the Global
 * Admin can change them in the app; `syncCatalog` then only adds permissions
 * that are new in code.
 */
const ROLE_SPECIFIC: Record<Exclude<BuiltinRole, "global_admin">, readonly PermissionCode[]> = {
  admin: [
    "currency.manage",
    "register.contract.files",
    "news.publish",
    "help.notes.manage",
    "tenders.read",
    "tenders.settings",
    "billing.receivable_type.manage",
    "notifications.template.manage",
    "register.location.write",
    "register.elevator.photo",
    "register.elevator.serial",
    "register.elevator.link_ups",
    "identity.user.manage",
    "audit.read",
    "register.client.write",
    "register.import",
    "register.qr.manage",
    "printing.printers.manage",
    "companydir.read",
    "companydir.sync",
    "bank.read",
    "bank.import",
    "admin.jobs.read",
    "admin.integrations.manage",
    "projects.read",
    "projects.task.work",
    "projects.task.write",
    "projects.manage",
    "procurement.read",
    "procurement.request.create",
    "procurement.manage",
    "procurement.quote.read",
    "procurement.sourcing.settings",
    "sales.read",
    "sales.write",
    "sales.contract.read",
    "mail.inbox.manage",
    "mail.erase",
    "files.manage",
    "telegram.chats.manage",
    "telegram.users.read",
    "telegram.review.maintenance",
    "telegram.review.installation",
    ROSTER_READERS,
  ],
  management: [
    "register.contract.files",
    "news.publish",
    "tenders.read",
    "audit.read",
    "servicing.read",
    "billing.read",
    "billing.export",
    "billing.period.reopen",
    "billing.deferral.write",
    "notifications.client.send",
    "bank.read",
    "projects.read",
    "projects.task.work",
    "projects.task.write",
    "projects.manage",
    "procurement.read",
    "procurement.request.create",
    "procurement.quote.read",
    "sales.read",
    "sales.write",
    "sales.offer.approve",
    "sales.contract.read",
    "sales.milestone.write",
    "reporting.overview.read",
    "reporting.refresh",
    "companydir.read",
    "telegram.users.read",
    "telegram.review.maintenance",
    "telegram.review.installation",
    ROSTER_READERS,
  ],
  accounting: [
    "currency.manage",
    "register.contract.files",
    "audit.read",
    "register.client.write",
    "register.building.write",
    "register.building.set_type",
    "register.contract.write",
    "register.fee.write",
    "register.import",
    "servicing.read",
    "billing.read",
    "billing.statement.generate",
    "billing.statement.approve",
    "billing.statement.correct",
    "billing.statement.manual_line",
    "billing.efactura.upload",
    "billing.payment.write",
    "billing.period.close",
    "billing.vat_rule.write",
    "billing.export",
    "billing.email.send",
    "billing.receivable_type.manage",
    "billing.deferral.write",
    "billing.deferral.approve",
    "billing.act_edit.write",
    "notifications.template.manage",
    "notifications.client.send",
    "bank.read",
    "bank.import",
    "bank.match",
    "bank.expense.assign",
    "bank.settings.write",
    "projects.read",
    "projects.task.work",
    "procurement.read",
    "procurement.quote.read",
    "procurement.sourcing.settings",
    "sales.contract.read",
    "companydir.read",
    "companydir.watch",
  ],
  servicing: [
    "register.location.write",
    "register.elevator.photo",
    "register.elevator.serial",
    "register.elevator.link_ups",
    "register.client.write",
    "register.building.write",
    "register.elevator.write",
    "register.qr.manage",
    "servicing.read",
    "servicing.idle.write",
    "servicing.idle.confirm",
    "servicing.parts.write",
    "servicing.parts.approve",
    "servicing.log.write",
    "billing.receivables.read",
    // Max 2026-12-29: edits of acts come to the Head of Servicing, prices included (ADR-114).
    "billing.act_edit.approve",
    "projects.read",
    "projects.task.work",
    "procurement.read",
    "procurement.request.create",
    "companydir.read",
    "companydir.watch",
    "servicing.assignment.write",
    "telegram.users.read",
    "telegram.review.maintenance",
    ROSTER_READERS,
    "roster.maintenance.manage",
  ],
  technician: [
    "register.location.write",
    "register.elevator.photo",
    "register.elevator.serial",
    "register.elevator.link_ups",
    "servicing.read",
    "servicing.idle.write",
    "servicing.parts.write",
    "servicing.log.write",
    "roster.maintenance.member",
  ],
  projects: [
    "notifications.client.send",
    "projects.read",
    "projects.task.work",
    "projects.task.write",
    "projects.manage",
    "procurement.read",
    "procurement.request.create",
    "companydir.read",
    "telegram.users.read",
    "telegram.review.installation",
    ROSTER_READERS,
  ],
  installation: [
    "register.location.write",
    "register.elevator.photo",
    "register.elevator.serial",
    "register.elevator.link_ups",
    "register.elevator.write",
    "servicing.read",
    "servicing.log.write",
    "projects.read",
    "projects.task.work",
    "projects.task.write",
    "procurement.read",
    "procurement.request.create",
    "telegram.review.installation",
    "roster.installation.member",
  ],
  // Head Of Installation (CRM revision 2 PR C, ADR-081): the installation team and its roster.
  installation_head: [
    "servicing.read",
    "projects.read",
    "projects.task.work",
    "projects.task.write",
    "procurement.read",
    "procurement.request.create",
    "companydir.read",
    "telegram.users.read",
    "telegram.review.installation",
    ROSTER_READERS,
    "roster.installation.manage",
  ],
  sales: [
    "tenders.read",
    "register.client.write",
    "register.building.write",
    "projects.read",
    "projects.task.work",
    "sales.read",
    "sales.write",
    "sales.contract.read",
    "companydir.read",
  ],
  legal: [
    "register.contract.write",
    "projects.read",
    "projects.task.work",
    "sales.read",
    "sales.contract.read",
    "sales.contract.register",
    "companydir.read",
  ],
  procurement: [
    "projects.read",
    "projects.task.work",
    "procurement.read",
    "procurement.request.create",
    "procurement.manage",
    "procurement.quote.read",
    // Max 2026-12-19: the procurement department decides which tenders to join and fills them in (ADR-095).
    "tenders.read",
    "tenders.decide",
    "tenders.bid",
    "companydir.read",
  ],
};

/**
 * Roles whose users must pass a second factor at sign-in (Phase 5, ADR-068:
 * a code by email first, SMS later). The catalogue sync writes it to
 * role.requires_2fa; a trigger keeps each user's two_factor_enabled in step.
 */
export const REQUIRES_2FA: ReadonlySet<BuiltinRole> = new Set([
  "global_admin",
  "admin",
  "accounting",
  "management",
]);

/** The role that always holds every permission and can't be edited (ADR-045). */
export const GLOBAL_ADMIN = "global_admin" satisfies BuiltinRole;

/** Every role, built-in or custom, gets these; they can't be taken from a role. */
export const BASE_PERMISSIONS: readonly PermissionCode[] = EVERYONE;

export function roleDefaults(role: BuiltinRole): readonly PermissionCode[] {
  if (role === GLOBAL_ADMIN) return PERMISSION_CODES.filter((code) => !isExplicitOnly(code));
  const office = FIELD_ROLES.includes(role) ? [] : OFFICE_TOOLS;
  return [...EVERYONE, ...STAFF_TOOLS, ...office, ...ROLE_SPECIFIC[role]];
}

/** How a built-in role signs in (docs/SECURITY.md section 1); custom roles choose. */
export const BUILTIN_SESSION_CLASS: Record<BuiltinRole, SessionClass> = {
  global_admin: "office_idle",
  admin: "office_idle",
  accounting: "office_idle",
  management: "office_idle",
  technician: "field",
  installation: "field",
  servicing: "office",
  projects: "office",
  sales: "office",
  legal: "office",
  procurement: "office",
  installation_head: "office",
};

export interface CatalogPermission {
  code: PermissionCode;
  module: string;
  sensitive: boolean;
  explicitOnly: boolean;
}

export const PERMISSIONS: readonly CatalogPermission[] = PERMISSION_CODES.map((code) => ({
  code,
  module: code.split(".")[0] ?? code,
  sensitive: SENSITIVE_PERMISSIONS.includes(code),
  explicitOnly: isExplicitOnly(code),
}));

export const ROLES: readonly BuiltinRole[] = ROLE_CODES;
