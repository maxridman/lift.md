/** The identity module's public API (docs/ARCHITECTURE.md section 4.2). */
export { PERMISSIONS, roleDefaults, SENSITIVE_PERMISSIONS } from "./catalog";
export { syncCatalog } from "./db/catalog-seed";
export { effectivePermissions, type PermissionOverride } from "./engine/effective";
export { actorForSession, type SessionLookup } from "./service/actor";
