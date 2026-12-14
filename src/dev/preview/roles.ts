import type { PermissionCode, RoleCode } from "@/platform/actor";
import { previewMarker } from "./marker";

/**
 * Dev-only stand-in for the server's rolePermissions() (SECURITY.md section 2),
 * so the preview can show each main user's view. Real permissions come from
 * the identity module from M1.
 */
export { previewMarker };

const ALL_STAFF: PermissionCode[] = ["identity.self.manage", "register.read", "register.map.read"];

export const PREVIEW_ROLE_PERMISSIONS: Partial<Record<RoleCode, PermissionCode[]>> = {
  admin: [
    ...ALL_STAFF,
    "identity.user.manage",
    "audit.read",
    "register.client.write",
    "register.import",
    "register.qr.manage",
    "register.location.write",
    "admin.jobs.read",
    "admin.integrations.manage",
  ],
  accounting: [
    ...ALL_STAFF,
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
    ...ALL_STAFF,
    "register.client.write",
    "register.building.write",
    "register.elevator.write",
    "register.qr.manage",
    "register.location.write",
    "servicing.read",
    "servicing.idle.write",
    "servicing.idle.confirm",
    "servicing.parts.write",
    "servicing.parts.approve",
    "servicing.log.write",
    "billing.receivables.read",
  ],
  projects: [...ALL_STAFF, "projects.read"],
  management: [
    ...ALL_STAFF,
    "audit.read",
    "servicing.read",
    "billing.read",
    "billing.period.reopen",
    "billing.export",
  ],
};

export const PREVIEW_ROLES = [
  "accounting",
  "admin",
  "projects",
  "servicing",
  "management",
] as const;
export type PreviewRole = (typeof PREVIEW_ROLES)[number];
export const PREVIEW_ROLE_COOKIE = "preview-role";
export const DEFAULT_PREVIEW_ROLE: PreviewRole = "accounting";

export function previewPermissions(role: string | undefined): {
  role: PreviewRole;
  permissions: PermissionCode[];
} {
  const r = (PREVIEW_ROLES as readonly string[]).includes(role ?? "")
    ? (role as PreviewRole)
    : DEFAULT_PREVIEW_ROLE;
  return { role: r, permissions: PREVIEW_ROLE_PERMISSIONS[r] ?? ALL_STAFF };
}

/** Sample people shown as the signed-in user for each role. */
export const PREVIEW_USERS: Record<PreviewRole, { name: string; email: string }> = {
  accounting: { name: "Maria Rusu", email: "m.rusu@lift.md" },
  admin: { name: "Andrei Ceban", email: "a.ceban@lift.md" },
  projects: { name: "Elena Moraru", email: "e.moraru@lift.md" },
  servicing: { name: "Serghei Volkov", email: "s.volkov@lift.md" },
  management: { name: "Victor Lungu", email: "v.lungu@lift.md" },
};
