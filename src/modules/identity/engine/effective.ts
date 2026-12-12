import { PERMISSION_CODES, type PermissionCode } from "@/platform/actor";

/**
 * effective(user) = (rolePermissions ∪ activeGrants) \ activeRevokes
 * (docs/SECURITY.md section 2). Pure: the caller passes `now`. An override is
 * active while `expiresAt` is null or still in the future; at the instant it
 * expires it no longer applies. A revoke always wins. Codes the application
 * no longer defines are dropped, so a stale row can't grant anything.
 */
export interface PermissionOverride {
  permission: PermissionCode;
  effect: "grant" | "revoke";
  expiresAt: Date | null;
}

const KNOWN: ReadonlySet<string> = new Set(PERMISSION_CODES);

export function effectivePermissions(
  rolePermissions: Iterable<string>,
  overrides: Iterable<PermissionOverride>,
  now: Date,
): ReadonlySet<PermissionCode> {
  const result = new Set<PermissionCode>();
  for (const code of rolePermissions) if (KNOWN.has(code)) result.add(code as PermissionCode);
  const revoked = new Set<PermissionCode>();
  for (const override of overrides) {
    if (!KNOWN.has(override.permission)) continue;
    if (override.expiresAt !== null && override.expiresAt <= now) continue;
    if (override.effect === "grant") result.add(override.permission);
    else revoked.add(override.permission);
  }
  for (const code of revoked) result.delete(code);
  return result;
}
