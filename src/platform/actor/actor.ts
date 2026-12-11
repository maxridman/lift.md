/**
 * Actor and permission check (docs/SECURITY.md section 2). M0 ships a stub
 * with the real signature; M1 builds ActorContext from the session and loads
 * effective permissions from the database. Hiding UI is never security: every
 * server action and query authorizes on its own.
 */
export const ROLE_CODES = [
  "admin",
  "management",
  "accounting",
  "servicing",
  "technician",
  "projects",
  "installation",
  "sales",
  "legal",
  "procurement",
] as const;
export type RoleCode = (typeof ROLE_CODES)[number];

/** MVP catalog from SECURITY.md; `projects.read` reserves the M4 name used by navigation. */
export const PERMISSION_CODES = [
  "identity.user.manage",
  "identity.self.manage",
  "audit.read",
  "register.read",
  "register.client.write",
  "register.building.write",
  "register.building.set_type",
  "register.elevator.write",
  "register.contract.write",
  "register.fee.write",
  "register.import",
  "register.qr.manage",
  "servicing.read",
  "servicing.idle.write",
  "servicing.idle.confirm",
  "servicing.parts.write",
  "servicing.parts.approve",
  "servicing.log.write",
  "billing.read",
  "billing.receivables.read",
  "billing.statement.generate",
  "billing.statement.approve",
  "billing.statement.correct",
  "billing.statement.manual_line",
  "billing.efactura.upload",
  "billing.payment.write",
  "billing.period.close",
  "billing.period.reopen",
  "billing.vat_rule.write",
  "billing.export",
  "admin.jobs.read",
  "admin.integrations.manage",
  "projects.read",
] as const;
export type PermissionCode = (typeof PERMISSION_CODES)[number];

export type ActorContext = {
  kind: "user";
  userId: string;
  role: RoleCode;
  permissions: ReadonlySet<PermissionCode>;
};

export function can(actor: ActorContext | null | undefined, permission: PermissionCode): boolean {
  return actor?.permissions.has(permission) ?? false;
}
