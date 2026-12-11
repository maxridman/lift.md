import type { ReactNode } from "react";

/**
 * Renders children only when the server-provided permission set has `permission`.
 * Cosmetic only: every service still calls authorize() (CLAUDE.md).
 */
export function PermissionGate({
  permissions,
  permission,
  fallback = null,
  children,
}: {
  permissions: ReadonlySet<string>;
  permission: string;
  fallback?: ReactNode;
  children: ReactNode;
}) {
  return <>{permissions.has(permission) ? children : fallback}</>;
}
