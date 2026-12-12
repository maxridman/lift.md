/**
 * Company directory: a read-only copy of the ASP state register (ADR-046).
 * Services and queries arrive with phase 9b steps 3 to 5; for now only the
 * pure name form is public, for the register's duplicate checks.
 */
export { normalizeCompanyName } from "./engine/normalize";
export type { CompanyStatus, LeaderRole } from "./engine/parse";
