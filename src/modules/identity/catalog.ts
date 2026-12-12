import { PERMISSION_CODES, type PermissionCode, ROLE_CODES, type RoleCode } from "@/platform/actor";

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
  "register.building.set_type",
  "register.fee.write",
  "billing.statement.approve",
  "billing.statement.correct",
  "billing.statement.manual_line",
  "billing.period.reopen",
  "billing.vat_rule.write",
  "admin.integrations.manage",
];

/** Every staff role gets these. */
const EVERYONE: readonly PermissionCode[] = ["identity.self.manage", "register.read"];

/** Every role but the global admin, whose defaults are the union of all of these (ADR-043). */
const ROLE_SPECIFIC: Record<Exclude<RoleCode, "global_admin">, readonly PermissionCode[]> = {
  admin: [
    "identity.user.manage",
    "audit.read",
    "register.client.write",
    "register.import",
    "register.qr.manage",
    "admin.jobs.read",
    "admin.integrations.manage",
  ],
  management: [
    "audit.read",
    "servicing.read",
    "billing.read",
    "billing.export",
    "billing.period.reopen",
    "projects.read",
  ],
  accounting: [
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
  ],
  servicing: [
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
  ],
  technician: [
    "servicing.read",
    "servicing.idle.write",
    "servicing.parts.write",
    "servicing.log.write",
  ],
  projects: ["projects.read"],
  installation: ["register.elevator.write", "servicing.read", "servicing.log.write"],
  sales: ["register.client.write"],
  legal: ["register.contract.write"],
  procurement: [],
};

/** Roles whose users must use 2FA once it exists (ADR-036: false for everyone in the first version). */
export const REQUIRES_2FA: ReadonlySet<RoleCode> = new Set();

export function roleDefaults(role: RoleCode): readonly PermissionCode[] {
  if (role === "global_admin") {
    return [...new Set([...EVERYONE, ...Object.values(ROLE_SPECIFIC).flat()])];
  }
  return [...EVERYONE, ...ROLE_SPECIFIC[role]];
}

export interface CatalogPermission {
  code: PermissionCode;
  module: string;
  sensitive: boolean;
}

export const PERMISSIONS: readonly CatalogPermission[] = PERMISSION_CODES.map((code) => ({
  code,
  module: code.split(".")[0] ?? code,
  sensitive: SENSITIVE_PERMISSIONS.includes(code),
}));

export const ROLES: readonly RoleCode[] = ROLE_CODES;
